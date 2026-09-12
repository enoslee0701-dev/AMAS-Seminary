import type { FailureReason } from './apiResult';

/**
 * 「后台同步」的通用追踪器：状态、订阅、重试，以及**版本与归属两条边界**。
 *
 * ## 为什么抽出来
 *
 * 成长档案那边先做了一版，结果漏了版本边界：v1 还挂着、v2 成功了、v1 迟到失败，
 * 于是状态被拉回失败、`lastFailed` 被填回旧档案，点重试把**旧的**推了上去
 * （监督实测 `calls=[v1, v2, v1]`）。owner 相同也照样发生 ——
 * **身份隔离拦不住版本倒退。**
 *
 * 课程进度是同一类后台同步。与其照抄那段代码（连同它的坑），
 * 不如把两条边界收在这里，谁用谁都带着：
 *
 * ```
 * seq === latest   只有最新那一次的结果算数，旧的回来晚了一律丢掉
 * owner 没变       换人之后这条结果属于上一个账号，不写给新的人，也不留给他重试
 * ```
 */
export interface SyncStatus<M = unknown> {
  state: 'idle' | 'syncing' | 'synced' | 'failed';
  /** 只有 failed 时有意义。 */
  reason?: FailureReason;
  /** 还有一份没推上去的东西可以重试吗。 */
  retryable?: boolean;
  /** 调用方自己的附加信息（例如是哪门课）。 */
  meta?: M;
}

export interface SyncTracker<P, M = unknown> {
  getStatus(): SyncStatus<M>;
  subscribe(fn: (s: SyncStatus<M>) => void): () => void;
  /** 跑一次同步。`owner` 是发起时的身份，`meta` 会原样带进状态里。 */
  run(payload: P, owner: string | null, meta?: M): Promise<void>;
  /** 把上一次没成功的原样再推一次；换人之后是空操作。 */
  retry(): Promise<void>;
}

export interface SyncTrackerOptions<P> {
  /** 真正发出去的那一步。成功返回 null，失败返回原因。 */
  push(payload: P): Promise<FailureReason | null>;
  /** 现在是谁。用于归属边界。 */
  currentOwner(): string | null;
  /** 后端 / 会话具备条件吗。不具备时 run 与 retry 都是空操作。 */
  available(): boolean;
}

export function createSyncTracker<P, M = unknown>(opts: SyncTrackerOptions<P>): SyncTracker<P, M> {
  let status: SyncStatus<M> = { state: 'idle' };
  const listeners = new Set<(s: SyncStatus<M>) => void>();
  let seq = 0;
  let lastFailed: { payload: P; owner: string | null; meta?: M } | null = null;

  const setStatus = (next: SyncStatus<M>) => {
    status = next;
    listeners.forEach(fn => { try { fn(status); } catch { /* 订阅方自己的问题 */ } });
  };

  const attempt = async (payload: P, owner: string | null, meta?: M): Promise<void> => {
    if (!opts.available()) return;
    /*
     * **发送之前**先核一次身份。
     *
     * growthSyncService 原来的 flush 就是这么写的：换人了就**根本不发**。
     * 只在 await 之后核是不够的 —— 那时请求已经带着新登录者的 token 发出去了，
     * 服务端可能已经把上一个人的内容写了进去，拦不回来；前端不记状态
     * 并不能撤销那次写入。（监督在 2d208fc 的收口派单里点名。）
     */
    if (opts.currentOwner() !== owner) return;
    const mine = ++seq;
    const stillCurrent = () => mine === seq && opts.currentOwner() === owner;
    setStatus({ state: 'syncing', meta });
    const reason = await opts.push(payload);
    if (!stillCurrent()) return;          // 旧的回来晚了 / 换人了：这结果不算数
    if (reason) {
      lastFailed = { payload, owner, meta };
      setStatus({ state: 'failed', reason, retryable: true, meta });
      return;
    }
    lastFailed = null;
    setStatus({ state: 'synced', meta });
  };

  return {
    getStatus: () => status,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    run: (payload, owner, meta) => attempt(payload, owner, meta),
    async retry() {
      const last = lastFailed;
      if (!last || !opts.available()) return;
      // 这里先挡一道（少走一趟），attempt 里还会在发送前再核一次
      if (opts.currentOwner() !== last.owner) return;
      await attempt(last.payload, last.owner, last.meta);
    },
  };
}
