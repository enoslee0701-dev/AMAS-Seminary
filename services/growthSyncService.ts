// growthSyncService — 基督徒成长档案的跨设备同步。
//
// 档案（Christian Profile 评估 + 事奉倾向 + 实践证据）以一份版本化 JSON 存储：
// localStorage 供即时启动，后端 /api/growth/state 作为共享存储（App 与
// 未来的 Web Discover 入口读写同一份）。合并策略：completedAt 较新者胜。
// 未登录 / 未配置后端时静默降级为本地模式。

import { fetchAuthed, getAccessToken } from './authService';
import { getAssessmentIdentity } from './assessmentStorage';
import { classifyFailure, type FailureReason } from './apiResult';

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export function isGrowthSyncAvailable(): boolean {
  return apiBase().length > 0 && Boolean(getAccessToken());
}

export async function fetchServerGrowth<T>(): Promise<T | null> {
  if (!isGrowthSyncAvailable()) return null;
  try {
    const res = await fetchAuthed(`${apiBase()}/api/growth/state`);
    if (!res.ok) return null;
    const body = (await res.json()) as { state?: T | null };
    return body.state ?? null;
  } catch {
    return null;
  }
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
 * 这里只负责**记下发生了什么**并通知订阅者。说什么话、怎么给重试入口，
 * 是界面的事（components/GrowthSyncNotice.tsx）。
 *
 * ⚠ 本机那份**一直都在**（localStorage 是即时启动的真相源）。
 * 所以任何措辞都不许说成「本机丢了」—— 没同步上去和本机丢失是两回事。
 */
export type GrowthSyncState = 'idle' | 'syncing' | 'synced' | 'failed';
export interface GrowthSyncStatus {
  state: GrowthSyncState;
  /** 只有 failed 时有意义。 */
  reason?: FailureReason;
  /** 还有一份没推上去的档案可以重试吗。 */
  retryable?: boolean;
}

let status: GrowthSyncStatus = { state: 'idle' };
const listeners = new Set<(s: GrowthSyncStatus) => void>();

function setStatus(next: GrowthSyncStatus): void {
  status = next;
  listeners.forEach(fn => { try { fn(status); } catch { /* 订阅方自己的问题，不影响同步 */ } });
}

export function getGrowthSyncStatus(): GrowthSyncStatus {
  return status;
}

/** 订阅同步状态变化。返回退订函数。 */
export function subscribeGrowthSync(fn: (s: GrowthSyncStatus) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 上一次没推成功的那份档案，留着给重试用（连同它属于谁）。 */
let lastFailed: { state: unknown; owner: string | null } | null = null;
/**
 * 每次真正发出去的上报领一个号。
 *
 * 没有它的时候谁后返回谁写状态：v1 还挂着、v2 推上去成功了、v1 这才失败 ——
 * 于是 `lastFailed` 被填回**旧的 v1**，用户点「重试同步」会把旧档案 PUT 上去，
 * 盖掉服务器上更新的那份。owner 相同也照样发生：身份隔离拦不住版本倒退。
 * （监督在 6d8684b 上指出，本机可控响应复现过。）
 */
let pushSeq = 0;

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
  if (!state || !isGrowthSyncAvailable()) return;
  if (getAssessmentIdentity() !== owner) return;   // 换人了，这份不是他的
  await push(state, owner);
}

/**
 * 真正发出去的那一步。**身份判据与原来完全一致**，这一包只是把结果记下来。
 * 失败不抛给调用方（上报本来就是尽力而为），但不再无声无息。
 */
async function push(state: unknown, owner: string | null): Promise<void> {
  const seq = ++pushSeq;
  /**
   * 这次的结果还算不算数：
   *
   * ```
   * seq === pushSeq              没有更新的一次上报 —— 旧的回来晚了一律丢掉，
   *                              否则会把状态拉回去、还把旧档案留作重试内容
   * 身份没变                     换人之后这条提示属于上一个账号，不许写给新的人
   * ```
   */
  const stillCurrent = () => seq === pushSeq && getAssessmentIdentity() === owner;
  setStatus({ state: 'syncing' });
  try {
    const res = await fetchAuthed(`${apiBase()}/api/growth/state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state }),
    });
    if (!stillCurrent()) return;
    if (!res.ok) {
      lastFailed = { state, owner };
      setStatus({ state: 'failed', reason: classifyFailure(res.status), retryable: true });
      return;
    }
    lastFailed = null;
    setStatus({ state: 'synced' });
  } catch {
    // localStorage 里那份一直都在；这里失败的只是「同步到账号」这一步
    if (!stillCurrent()) return;
    lastFailed = { state, owner };
    setStatus({ state: 'failed', reason: 'network', retryable: true });
  }
}

/**
 * 把上一次没推成功的那份原样再推一次。
 *
 * **仍然核身份**：换人之后不许把上一个人的档案写进这个账号 ——
 * 这条与防抖那条是同一个规矩，不能因为「是用户手点的重试」就放宽。
 */
export async function retryGrowthPush(): Promise<void> {
  const last = lastFailed;
  if (!last || !isGrowthSyncAvailable()) return;
  if (getAssessmentIdentity() !== last.owner) return;
  await push(last.state, last.owner);
}

/** 防抖上报（评估完成 / 档案更新 / 撤销时调用）。 */
export function scheduleGrowthPush(state: unknown, debounceMs = 1500): void {
  if (!isGrowthSyncAvailable()) return;
  pending = state;
  pendingOwner = getAssessmentIdentity();
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushTimer = null; void flush(); }, debounceMs);
}
