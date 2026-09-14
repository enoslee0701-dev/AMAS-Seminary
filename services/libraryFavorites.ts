import { useSyncExternalStore } from 'react';
import { getScopedIdentity, subscribeScopedIdentity } from './scopedLocalStore';

/**
 * 图书馆收藏的进程内共享状态。
 *
 * ## 要解决的两件事（都是实测出来的）
 *
 * ### 1. 收藏完切个页面就没了
 *
 * `LibraryView` 原本把收藏放在自己的 `useState` 里。App 里切标签页会把
 * 视图卸载（`App.tsx` 按 `currentView` 条件渲染），回来时重新挂载、
 * 状态归零；而重新挂载时的 `listFavorites()` 在没有后端的本地模式下返回
 * 空数组，什么也补不回来。
 *
 * ```
 * 实测  图书馆点一下收藏 → 星星填充、没有任何报错
 *       切到「我的」再切回图书馆 → 收藏数 1 → 0，星星空了
 * ```
 *
 * ### 2.「我的」页的「收藏图书」永远是 0
 *
 * `ProfileView` 的统计只走后端（`getAccessToken()` 为空时整个 effect 直接
 * return），所以本地模式下它跟用户刚刚做的事情完全脱节 —— 收藏了 3 本，
 * 那里还是 0。两个页面各查各的，本来也对不上。
 *
 * ## 这个模块的职责
 *
 * 当一份「当前已知的收藏」的单一事实来源，两个页面都读它：
 *
 * - 后端有数据时，由调用方 `seedFromServer()` 灌进来，服务端说了算；
 * - 没有后端时，就是用户本次操作的结果，至少在这一次运行里是一致的。
 *
 * 刻意**不**写 localStorage：收藏是账号数据，不是浏览器偏好。本地模式下
 * 把它写进磁盘会让人以为「已经保存好了」，而实际上一旦接上后端就会被
 * 服务端数据覆盖。离线横幅已经明说了云端同步未启用，这里保持同一口径 ——
 * 只保证「这一次打开 App 期间看到的是一致的」，不假装已经持久化。
 *
 * ## 按人分（本轮补的）
 *
 * 上一版是**一个全局集合**。不写盘不等于换个人就看不见 ——
 * 它活在同一个进程里：
 *
 * ```
 * 甲登录 → 图书馆收藏《认识神》→ 退出
 * 乙登录 → 图书馆那颗星还是填充的；「我的」页「收藏图书」是 1
 *          （乙从没收藏过任何东西。实测复现，用例见
 *           tests/components/library/libraryFavoritesIdentity.test.tsx）
 * ```
 *
 * 没配后端时一路都补不回来：`seedFromServer([])` 刻意不覆盖本地那份
 * （那是为了不把用户刚点的收藏抹掉），于是甲留下的集合原样留给乙。
 *
 * 所以按身份分桶，规矩跟本仓其它按人分的本机数据一致
 * （services/scopedLocalStore）：
 *
 * ```
 * 没有身份    既不读也不写 —— 不替任何人显示收藏，也不悄悄记在「没有人」名下
 * 异步入口    发起时把 owner 记下，回来时身份变了就放弃这次写入
 * 换人        当场广播，挂着的页面按新身份重读（不靠重新挂载）
 * ```
 */
const EMPTY: ReadonlySet<string> = new Set<string>();

/** 每个账号一份。不写盘 —— 只活在这一次运行里。 */
const buckets = new Map<string, ReadonlySet<string>>();
const listeners = new Set<() => void>();

const emit = () => { for (const l of listeners) l(); };

/* 换人了当场重画：图书馆 / 「我的」可能都还挂着，不会因为换账号重新挂载。 */
subscribeScopedIdentity(emit);

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/**
 * 当前账号已知的收藏 id。没有身份就是空的 —— 不替任何人显示。
 * 返回的是不可变快照（同一份桶返回同一个对象），可直接用于 useSyncExternalStore。
 */
export function getFavorites(): ReadonlySet<string> {
  const id = getScopedIdentity();
  if (!id) return EMPTY;
  return buckets.get(id) ?? EMPTY;
}

/**
 * 归属校验：`owner` 是调用方在**发起那一刻**取的身份。
 * 现在换人了就不写 —— 宁可丢一次，也不把甲的收藏记到乙名下。
 */
function ownerNow(owner?: string | null): string | null {
  const id = getScopedIdentity();
  if (!id) return null;
  if (owner !== undefined && owner !== id) return null;
  return id;
}

/** 整份替换（例如后端返回的权威列表）。没有身份 / 换了人就不写。 */
export function setFavorites(next: Iterable<string>, owner?: string | null): void {
  const id = ownerNow(owner);
  if (!id) return;
  buckets.set(id, new Set(next));
  emit();
}

/**
 * 后端返回的列表。空数组**不覆盖**本地已有的 —— 本地模式下 `listFavorites()`
 * 恒返回 `[]`，用它覆盖会把用户刚点的收藏抹掉（这正是缺陷 1 的一半成因）。
 */
export function seedFromServer(serverIds: string[], owner?: string | null): void {
  if (!serverIds.length) return;
  setFavorites(serverIds, owner);
}

export interface FavoriteToggle {
  /** 真的记下了没有。没有身份（或发起后换了人）时是 false。 */
  recorded: boolean;
  /** 翻转后是否已收藏。没记下时是「现在的样子」，界面据此不要乱改星星。 */
  favorited: boolean;
}

/** 翻转一本书的收藏状态。 */
export function toggleFavorite(id: string, owner?: string | null): FavoriteToggle {
  const who = ownerNow(owner);
  if (!who) return { recorded: false, favorited: getFavorites().has(id) };
  const cur = buckets.get(who) ?? EMPTY;
  const next = new Set(cur);
  const nowFav = !next.has(id);
  if (nowFav) next.add(id); else next.delete(id);
  buckets.set(who, next);
  emit();
  return { recorded: true, favorited: nowFav };
}

/** 测试用：清空所有账号的。 */
export function resetFavorites(): void {
  buckets.clear();
  emit();
}

/** 订阅式读取。两个页面读到的永远是**当前账号**那一份。 */
export function useLibraryFavorites(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, getFavorites, getFavorites);
}
