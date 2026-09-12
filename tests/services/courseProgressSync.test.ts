import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 课程学习进度的同步反馈。
 *
 * ## 先核清楚一件事：这里**没有本机持久化**
 *
 * `handleCourseProgress` 只 `setAllCourses(...)`（React state），
 * 启动时从 `listMyProgress()` 重灌。全仓没有任何把进度写进 localStorage 的地方。
 * 所以 POST 失败之后：
 *
 * ```
 * 本次会话里看得见进度  →  重开 App 就没了  →  而且一个字都没说
 * ```
 *
 * 这跟成长档案不一样（那边 localStorage 一直有那份），措辞不能照搬 ——
 * **不许说「这台设备上的记录还在」**，因为这里不在。
 *
 * 而 `apiSetCourseProgress(...).catch(...)` 更是空挂：这个函数失败时
 * `return null`，**从来不抛**，所以那个 catch 一次都不会执行。
 *
 * 本机 fixture：fetch 与身份替身，不连后端。
 */

let identity: string | null = 'u1';
const fetchAuthedMock = vi.fn();

vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => fetchAuthedMock(...a),
  getAccessToken: () => (identity ? `token-${identity}` : null),
  getCurrentUser: () => (identity ? { id: identity } : null),
}));

const BASE = 'http://backend.test';
const withBackend = () => {
  (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as unknown as { env: Record<string, string> }).env ??= {}).VITE_API_BASE_URL = BASE;
};
const flushMicrotasks = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

beforeEach(() => {
  vi.resetModules();
  identity = 'u1';
  fetchAuthedMock.mockReset();
  fetchAuthedMock.mockResolvedValue(new Response(JSON.stringify({ progress: 50, completedLessons: 5 }), { status: 200 }));
  withBackend();
});

describe('setCourseProgress 的结果要带原因', () => {
  const svc = () => import('../../services/coursesService');

  it('★ 成功返回服务端那份', async () => {
    const r = await (await svc()).setCourseProgress('c1', 50, 5);
    expect(r.ok).toBe(true);
  });

  it('★ 503 / 403 / 连不上分得开', async () => {
    const m = await svc();
    fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 503 }));
    expect((await m.setCourseProgress('c1', 1, 1) as { reason?: string }).reason).toBe('unavailable');
    fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 403 }));
    expect((await m.setCourseProgress('c1', 1, 1) as { reason?: string }).reason).toBe('forbidden');
    fetchAuthedMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect((await m.setCourseProgress('c1', 1, 1) as { reason?: string }).reason).toBe('network');
  });

  it('★ 200 但 body 不成形：不算成功（e240 那条教训）', async () => {
    fetchAuthedMock.mockResolvedValue(new Response('null', { status: 200 }));
    const r = await (await svc()).setCourseProgress('c1', 1, 1) as { ok: boolean };
    expect(r.ok).toBe(false);
  });
});

describe('进度同步的可见性与补救', () => {
  const sync = () => import('../../services/courseProgressSync');

  it('★ 失败会被记下来，并说明这次是哪门课', async () => {
    fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 503 }));
    const m = await sync();
    await m.pushCourseProgress('c1', 50, 5, identity);
    const st = m.getCourseProgressStatus();
    expect(st.state).toBe('failed');
    expect(st.reason).toBe('unavailable');
    expect(st.meta?.courseId).toBe('c1');
  });

  it('★ 成功之后没有要说的', async () => {
    const m = await sync();
    await m.pushCourseProgress('c1', 50, 5, identity);
    expect(m.getCourseProgressStatus().state).toBe('synced');
  });

  it('★ 重试推的是同一门课同一个进度', async () => {
    fetchAuthedMock.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const m = await sync();
    await m.pushCourseProgress('c7', 80, 8, identity);
    expect(m.getCourseProgressStatus().state).toBe('failed');

    fetchAuthedMock.mockResolvedValue(new Response(JSON.stringify({ progress: 80, completedLessons: 8 }), { status: 200 }));
    await m.retryCourseProgress();
    expect(m.getCourseProgressStatus().state).toBe('synced');
    const last = fetchAuthedMock.mock.calls[fetchAuthedMock.mock.calls.length - 1] as [string, RequestInit];
    expect(last[0]).toContain('/api/courses/c7/progress');
    expect(JSON.parse(String(last[1].body))).toEqual({ progress: 80, completedLessons: 8 });
  });

  it('★ 换了人之后重试：一次都不发（沿用成长档案那条边界）', async () => {
    fetchAuthedMock.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const m = await sync();
    await m.pushCourseProgress('c7', 80, 8, identity);
    identity = 'u2';
    const before = fetchAuthedMock.mock.calls.length;
    await m.retryCourseProgress();
    expect(fetchAuthedMock.mock.calls.length).toBe(before);
  });

  it('★ 旧的那次失败回来晚了：不许改写较新的已同步，也不留作重试内容', async () => {
    /* 成长档案上刚踩过这条（6d8684b），这里从一开始就带上版本边界。 */
    const calls: Array<{ resolve: (r: Response) => void }> = [];
    fetchAuthedMock.mockImplementation(() => new Promise<Response>(resolve => { calls.push({ resolve }); }));
    const m = await sync();

    const p1 = m.pushCourseProgress('c1', 10, 1, identity);
    const p2 = m.pushCourseProgress('c1', 20, 2, identity);
    await flushMicrotasks();
    expect(calls).toHaveLength(2);

    calls[1].resolve(new Response(JSON.stringify({ progress: 20, completedLessons: 2 }), { status: 200 }));
    await p2;
    expect(m.getCourseProgressStatus().state).toBe('synced');

    calls[0].resolve(new Response('{}', { status: 503 }));
    await p1;
    expect(m.getCourseProgressStatus().state, '旧的不该把状态拉回失败').toBe('synced');

    const before = calls.length;
    await m.retryCourseProgress();
    expect(calls.length, '没有该重试的东西').toBe(before);
  });
});
