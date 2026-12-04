// growthSyncService — 基督徒成长档案的跨设备同步。
//
// 档案（Christian Profile 评估 + 事奉倾向 + 实践证据）以一份版本化 JSON 存储：
// localStorage 供即时启动，后端 /api/growth/state 作为共享存储（App 与
// 未来的 Web Discover 入口读写同一份）。合并策略：completedAt 较新者胜。
// 未登录 / 未配置后端时静默降级为本地模式。

import { fetchAuthed, getAccessToken } from './authService';
import { getAssessmentIdentity } from './assessmentStorage';
import { classifyFailure } from './apiResult';
import { createSyncTracker, type SyncStatus } from './syncTracker';

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export function isGrowthSyncAvailable(): boolean {
  return apiBase().length > 0 && Boolean(getAccessToken());
}

/** 账号里那份。`ok: false` 是没读到（断网 / 服务器出错），和「账号里没有」不是一回事。 */
export async function readServerGrowth(): Promise<{ ok: boolean; state: unknown }> {
  if (!isGrowthSyncAvailable()) return { ok: false, state: null };
  try {
    const res = await fetchAuthed(`${apiBase()}/api/growth/state`);
    if (!res.ok) return { ok: false, state: null };
    const body = (await res.json()) as { state?: unknown };
    return { ok: true, state: body.state ?? null };
  } catch {
    return { ok: false, state: null };
  }
}

export async function fetchServerGrowth<T>(): Promise<T | null> {
  return (await readServerGrowth()).state as T | null;
}

/**
 * 最近一次同步的结果。
 *
 * ## 为什么要有它
 *
 * `flush()` 原来把所有失败吞掉，界面完全无感：用户做完评估、本机存下了，
 * 而 PUT 失败了一个字都不说；换台设备登录才发现档案不在那儿，
 * 既不知道为什么，也不知道怎么补。产品文档把成长档案列为**跨设备**的
 * 真实链路，所以「悄悄没传上去」是缺口。
 *
 * ⚠ 本机那份**一直都在**（localStorage 是即时启动的真相源）。
 * 所以任何措辞都不许说成「本机丢了」—— 没同步上去和本机丢失是两回事。
 *
 * ## 版本与归属两条边界走公共实现
 *
 * 这两条原来在这里写过一份（其中版本那条还是补出来的，见 6d8684b → c9536d3），
 * 课程进度那边又要用。现在统一走 `services/syncTracker.ts`，
 * 两处只剩一份实现，不会再各自漂移（ARCHITECTURE_RULES §10）。
 * 迁移时特意确认了 tracker 在**发送之前**也核身份 —— 那是本文件原来
 * flush 里就有的一道，不能丢。
 */
export type GrowthSyncState = SyncStatus['state'];
export type GrowthSyncStatus = SyncStatus;

const tracker = createSyncTracker<unknown>({
  available: isGrowthSyncAvailable,
  currentOwner: getAssessmentIdentity,
  async push(state) {
    try {
      const res = await fetchAuthed(`${apiBase()}/api/growth/state`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state }),
      });
      return res.ok ? null : classifyFailure(res.status);
    } catch {
      // localStorage 里那份一直都在；这里失败的只是「同步到账号」这一步
      return 'network';
    }
  },
});

export const getGrowthSyncStatus = (): GrowthSyncStatus => tracker.getStatus();

/** 订阅同步状态变化。返回退订函数。 */
export const subscribeGrowthSync = (fn: (s: GrowthSyncStatus) => void): (() => void) =>
  tracker.subscribe(fn);

/** 把上一次没推成功的那份原样再推一次。换人之后是空操作。 */
export const retryGrowthPush = (): Promise<void> => tracker.retry();

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pending: unknown = null;
/* 这份待上报的档案属于**排队那一刻**的身份。防抖有 1500ms，
   期间足够换一个人登录；那时再 PUT 出去，用的是新登录者的 token，
   等于把上一个人的档案写进这个人的账号。所以排队时把归属记下来，
   真要发之前再核一次，对不上就丢掉这次上报。
   （这条竞态用本地可控延迟夹具在存储层复现过；跨账号那一段需要真实后端
   与两个账号，没有实测，只按机制处理。） */
let pendingOwner: string | null = null;

async function flush(): Promise<void> {
  const state = pending;
  const owner = pendingOwner;
  pending = null;
  pendingOwner = null;
  if (!state) return;
  // 身份与版本两条边界都在 tracker 里（含**发送前**那一次核对）
  await tracker.run(state, owner);
}

/** 防抖上报（评估完成 / 档案更新 / 撤销时调用）。 */
export function scheduleGrowthPush(state: unknown, debounceMs = 1500): void {
  if (!isGrowthSyncAvailable()) return;
  pending = state;
  pendingOwner = getAssessmentIdentity();
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushTimer = null; void flush(); }, debounceMs);
}

/** 马上写，并等结果。还在排队的那份作废，免得它晚到又盖回来。 */
export async function pushGrowthNow(state: unknown): Promise<boolean> {
  if (!isGrowthSyncAvailable()) return false;
  if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
  pending = null;
  pendingOwner = null;
  await tracker.run(state, getAssessmentIdentity());
  return tracker.getStatus().state === 'synced';
}
