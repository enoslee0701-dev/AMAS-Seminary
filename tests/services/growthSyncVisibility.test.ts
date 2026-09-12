import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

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
