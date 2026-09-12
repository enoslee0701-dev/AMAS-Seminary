/**
 * 图书馆书目的本机缓存。
 *
 * ## 为什么需要
 *
 * 课程目录（`amas_courses`）和公告（`services/newsFeed` 的缓存）都会把上次拿到的
 * 真内容留在本机；图书馆没有。于是学员在线时浏览过整馆书目，一旦离线 / 数据面
 * 没配（本地最常见的 503），界面就只剩源码里那 **6 本示例书** ——
 * 标注是诚实的（「以下是示例条目，不是学院书目」），但他上次看到的那份真书目
 * 一条都没留下。对在网络不稳的宣教工场上课的人，这是实打实的损失。
 *
 * ## 规矩
 *
 * ```
 * 不分账号   书目是公共信息（跟课程目录同性质）；
 *            个人收藏另存（services/libraryFavorites，按账号分桶），这里一个字不碰
 * 只存书目   标题、作者、分类、类型、简介、封面 —— 不存任何跟人有关的东西
 * 成功空≠失败 服务端确认「一本都没有」是**已知事实**，照存；拒收空数组会让学院
 *            清空书目之后、下次离线重开又把旧目录复活（监督在 4d56f4d 上指出）。
 *            「拿不到」那条路调用方压根不会来写这一层
 * 坏了当没有 解析不出来 / 不是数组 / 条目全是坏形状，一律当没有缓存，不崩
 * 写不成不装 写回失败如实返回 false，界面不据此声称「已缓存」
 * 带时间戳   界面要如实说「这是上次加载到的那份（离线）」，就得知道是什么时候的
 * 不存图标   书目对象上挂着一个 lucide 组件（`icon`）—— JSON 化之后变成 `{}`，
 *            再拿去渲染就是 `Element type is invalid` 白屏。**存之前摘掉，
 *            读回来按 type 重新配**（用例里已经把这条钉住了）
 * ```
 */

export const LIBRARY_CACHE_KEY = 'amas_library_catalog_v1';

export interface CachedCatalog<T> {
  books: T[];
  /** 上次成功从学院拿到书目的时间（ISO）。 */
  fetchedAt: string;
}

const getRaw = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};

/**
 * 存这次拿到的书目。返回是否真的落盘。
 *
 * `icon` 不存 —— 它是个 React 组件，JSON 化之后只剩 `{}`，读回来渲染会炸。
 */
export function writeLibraryCache<T extends { id: string | number; title: string }>(
  books: T[],
  now: () => string = () => new Date().toISOString(),
): boolean {
  /* 空数组照存 —— 那是服务端确认的空目录。只有「根本不是数组」才拒。 */
  if (!Array.isArray(books)) return false;
  const stripped = books.map(b => {
    const { icon, ...rest } = b as T & { icon?: unknown };
    return rest as T;
  });
  const payload: CachedCatalog<T> = { books: stripped, fetchedAt: now() };
  try {
    const text = JSON.stringify(payload);
    localStorage.setItem(LIBRARY_CACHE_KEY, text);
    return getRaw(LIBRARY_CACHE_KEY) === text;     // 写完读回核对
  } catch {
    return false;                                   // 配额满 / 隐私模式
  }
}

/**
 * 上次存下的书目。没有 / 坏了都回 null —— 调用方据此决定回落到示例。
 *
 * `restoreIcon` 由调用方给：缓存里没有图标（存不了），读回来按书的 type 重新配。
 */
export function readLibraryCache<T extends { id: string | number; title: string }>(
  restoreIcon?: (book: T) => T,
): CachedCatalog<T> | null {
  try {
    const raw = getRaw(LIBRARY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const books = (parsed as CachedCatalog<T>).books;
    if (!Array.isArray(books)) return null;
    const clean = books.filter(b => b && (typeof b.id === 'string' || typeof b.id === 'number') && typeof b.title === 'string');
    /* 空的缓存是「有缓存、里面没有书」——不能回 null，那会让界面回落到示例书，
       等于把学院已经清空的书目又变回来。只有「本来有条目、但全是坏形状」
       才算缓存坏了。 */
    if (books.length > 0 && clean.length === 0) return null;
    const fetchedAt = typeof (parsed as CachedCatalog<T>).fetchedAt === 'string'
      ? (parsed as CachedCatalog<T>).fetchedAt
      : '';
    return { books: restoreIcon ? clean.map(restoreIcon) : clean, fetchedAt };
  } catch {
    return null;
  }
}

/** 「2026-09-13」这样的一段，给界面说明是什么时候的那一份。 */
export function cacheDateText(fetchedAt: string): string {
  return typeof fetchedAt === 'string' && fetchedAt.length >= 10 ? fetchedAt.slice(0, 10) : '';
}
