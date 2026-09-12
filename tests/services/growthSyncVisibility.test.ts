import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/** 让 promise 回调跑完。这里不涉及 React，只是把微任务排空。 */
const act = async (fn: () => void | Promise<void>) => { await fn(); await Promise.resolve(); await Promise.resolve(); };

/**
 * 评估档案同步失败的**可见性**与**恢复入口**。
 *
 * ## 缺口
 *
 * `flush()` 把所有失败吞掉（`catch { /* best-effort *\/ }`），界面完全无感：
 *
 * ```
 * 用户做完评估 → 本机存下了（这一点是事实，没问题）
 *              → PUT /api/growth/state 失败 → 一个字都没说
 *              → 换台设备登录，档案不在那儿，也不知道为什么、更不知道怎么补
 * ```
 *
 * 产品文档把成长档案列为**跨设备**的真实链路，所以「悄悄没传上去」是缺口。
 *
 * ## 这一包只做两件事
 *
 * ```
 * 让失败能被看见   记下最近一次同步的结果，界面据此说一句
 * 给一条补救的路   重试按钮，把同一份档案原样再推一次
 * ```
 *
 * **不动**合并算法、不动身份隔离（`pendingOwner` 那套保持原样），
 * 也**不说「本机丢了」** —— 本机那份还在，这是事实。
 *
 * 本机 fixture：authService 与 assessmentStorage 替身，不连后端。
 */

let identity: string | null = 'u1';
const fetchAuthedMock = vi.fn();

vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => fetchAuthedMock(...a),
  getAccessToken: () => (identity ? `token-${identity}` : null),
}));
vi.mock('../../services/assessmentStorage', () => ({
  getAssessmentIdentity: () => identity,
}));

const BASE = 'http://backend.test';
const withBackend = () => {
  (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as unknown as { env: Record<string, string> }).env ??= {}).VITE_API_BASE_URL = BASE;
};
const load = () => import('../../services/growthSyncService');
const STATE = (v: number) => ({ v: 2, marker: v });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  identity = 'u1';
  fetchAuthedMock.mockReset();
  fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 200 }));
  withBackend();
});
afterEach(() => { vi.useRealTimers(); });

describe('同步结果要能被看见', () => {
  it('★ 成功之后：状态是「已同步」，没有要说的话', async () => {
    const m = await load();
    m.scheduleGrowthPush(STATE(1), 10);
    await vi.advanceTimersByTimeAsync(20);
    const st = m.getGrowthSyncStatus();
    expect(st.state).toBe('synced');
  });

  it('★ 503：记下失败与原因，界面才有话可说', async () => {
    fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 503 }));
    const m = await load();
    m.scheduleGrowthPush(STATE(1), 10);
    await vi.advanceTimersByTimeAsync(20);
    const st = m.getGrowthSyncStatus();
    expect(st.state).toBe('failed');
    expect(st.reason).toBe('unavailable');
  });

  it('★ 请求根本没发出去：也记下来', async () => {
    fetchAuthedMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const m = await load();
    m.scheduleGrowthPush(STATE(1), 10);
    await vi.advanceTimersByTimeAsync(20);
    expect(m.getGrowthSyncStatus().reason).toBe('network');
  });

  it('★ 订阅者会收到变化（界面据此刷新那一行）', async () => {
    fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 503 }));
    const m = await load();
    const seen: string[] = [];
    const off = m.subscribeGrowthSync(s => { seen.push(s.state); });
    m.scheduleGrowthPush(STATE(1), 10);
    await vi.advanceTimersByTimeAsync(20);
    off();
    expect(seen).toContain('failed');
  });
});

describe('补救：原样再推一次', () => {
  it('★ 重试推的是同一份档案，成功后状态转为已同步', async () => {
    fetchAuthedMock.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const m = await load();
    m.scheduleGrowthPush(STATE(7), 10);
    await vi.advanceTimersByTimeAsync(20);
    expect(m.getGrowthSyncStatus().state).toBe('failed');

    fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 200 }));
    await m.retryGrowthPush();
    expect(m.getGrowthSyncStatus().state).toBe('synced');
    const last = fetchAuthedMock.mock.calls[fetchAuthedMock.mock.calls.length - 1] as [string, RequestInit];
    expect(JSON.parse(String(last[1].body)).state.marker).toBe(7);   // 原样，不是别的
  });

  it('★ 换了人之后重试：不许把上一个人的档案写进这个账号', async () => {
    fetchAuthedMock.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const m = await load();
    m.scheduleGrowthPush(STATE(7), 10);
    await vi.advanceTimersByTimeAsync(20);

    identity = 'u2';
    const before = fetchAuthedMock.mock.calls.length;
    await m.retryGrowthPush();
    expect(fetchAuthedMock.mock.calls.length).toBe(before);   // 一次都没发
  });

  it('★ 没有待补救的东西时重试是空操作', async () => {
    const m = await load();
    await m.retryGrowthPush();
    expect(fetchAuthedMock).not.toHaveBeenCalled();
  });
});

describe('身份隔离保持原样', () => {
  it('★ 防抖期间换人：仍然不发（这条是原有行为，不能被这一包破坏）', async () => {
    const m = await load();
    m.scheduleGrowthPush(STATE(1), 50);
    identity = 'u2';
    await vi.advanceTimersByTimeAsync(60);
    expect(fetchAuthedMock).not.toHaveBeenCalled();
  });
});

describe('两次同步撞在一起时的版本边界（监督在 6d8684b 上指出）', () => {
  /**
   * `push` 原来没有版本号，谁后返回谁写状态：
   *
   * ```
   * v1 还挂着 → v2 推上去并成功 → v1 这才失败
   * → 把 lastFailed 填回**旧的 v1** → 用户点「重试同步」
   * → 把旧档案 PUT 上去，盖掉服务器上更新的 v2
   * ```
   *
   * owner 相同也照样发生 —— 身份隔离拦不住版本倒退。
   */

  /** 按调用顺序逐个放行的 fetch 替身。 */
  const deferredFetch = () => {
    const calls: Array<{ body: unknown; resolve: (r: Response) => void; reject: (e: unknown) => void }> = [];
    fetchAuthedMock.mockImplementation((_url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      calls.push({ body: JSON.parse(String(init.body)), resolve, reject });
    }));
    return calls;
  };

  it('★ 旧的那次失败回来晚了：不许改写「已同步」，更不许留作重试内容', async () => {
    const calls = deferredFetch();
    const m = await load();

    m.scheduleGrowthPush(STATE(1), 10);
    await vi.advanceTimersByTimeAsync(20);          // v1 发出去，挂住
    m.scheduleGrowthPush(STATE(2), 10);
    await vi.advanceTimersByTimeAsync(20);          // v2 发出去，挂住
    expect(calls).toHaveLength(2);

    await act(async () => { calls[1].resolve(new Response('{}', { status: 200 })); });
    expect(m.getGrowthSyncStatus().state).toBe('synced');

    await act(async () => { calls[0].resolve(new Response('{}', { status: 503 })); });
    expect(m.getGrowthSyncStatus().state, '旧的那次不该把状态拉回失败').toBe('synced');

    const before = calls.length;
    await m.retryGrowthPush();
    expect(calls.length, '没有该重试的东西').toBe(before);
  });

  it('★ 新的那次失败、旧的迟到成功：重试推的是**新的**那份', async () => {
    const calls = deferredFetch();
    const m = await load();

    m.scheduleGrowthPush(STATE(1), 10);
    await vi.advanceTimersByTimeAsync(20);
    m.scheduleGrowthPush(STATE(2), 10);
    await vi.advanceTimersByTimeAsync(20);

    await act(async () => { calls[1].resolve(new Response('{}', { status: 503 })); });
    await act(async () => { calls[0].resolve(new Response('{}', { status: 200 })); });
    expect(m.getGrowthSyncStatus().state, '旧的成功不该把失败洗掉').toBe('failed');

    /* 重试发出去之后**不要 await 到底** —— 这个替身要人工放行，
       等它会把测试挂死（第一版就这么超时了 5 秒）。先看它发了什么，再放行。 */
    const retrying = m.retryGrowthPush();
    await Promise.resolve();
    expect((calls[calls.length - 1].body as { state: { marker: number } }).state.marker).toBe(2);
    await act(async () => { calls[calls.length - 1].resolve(new Response('{}', { status: 200 })); });
    await retrying;
    expect(m.getGrowthSyncStatus().state).toBe('synced');
  });

  it('★ 换了账号之后旧响应回来：不许写新账号的同步提示', async () => {
    const calls = deferredFetch();
    const m = await load();

    m.scheduleGrowthPush(STATE(1), 10);
    await vi.advanceTimersByTimeAsync(20);
    identity = 'u2';                                // 请求还在路上，换人了
    await act(async () => { calls[0].resolve(new Response('{}', { status: 503 })); });

    expect(m.getGrowthSyncStatus().state, '这条提示属于上一个账号').not.toBe('failed');
    const before = calls.length;
    await m.retryGrowthPush();
    expect(calls.length).toBe(before);              // 也不许留给新账号去重试
  });
});
