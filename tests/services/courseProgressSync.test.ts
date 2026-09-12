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

/* ⚠ 一个 Response 实例的 body 只能读一次。用 mockResolvedValue(new Response(...))
   会让每次调用拿到**同一个**实例，第二次 res.json() 直接抛 —— 于是重试被当成
   server-error。这里一律用 mockImplementation 每次新建一个。 */

beforeEach(() => {
  vi.resetModules();
  identity = 'u1';
  fetchAuthedMock.mockReset();
  fetchAuthedMock.mockImplementation(async () => new Response(JSON.stringify({ progress: 50, completedLessons: 5 }), { status: 200 }));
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
    fetchAuthedMock.mockImplementation(async () => new Response('{}', { status: 503 }));
    expect((await m.setCourseProgress('c1', 1, 1) as { reason?: string }).reason).toBe('unavailable');
    fetchAuthedMock.mockImplementation(async () => new Response('{}', { status: 403 }));
    expect((await m.setCourseProgress('c1', 1, 1) as { reason?: string }).reason).toBe('forbidden');
    fetchAuthedMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect((await m.setCourseProgress('c1', 1, 1) as { reason?: string }).reason).toBe('network');
  });

  it('★ 200 但 body 不成形：不算成功（e240 那条教训）', async () => {
    fetchAuthedMock.mockImplementation(async () => new Response('null', { status: 200 }));
    const r = await (await svc()).setCourseProgress('c1', 1, 1) as { ok: boolean };
    expect(r.ok).toBe(false);
  });
});

describe('进度同步的可见性与补救', () => {
  const sync = () => import('../../services/courseProgressSync');

  it('★ 失败会被记下来，并说明这次是哪门课', async () => {
    fetchAuthedMock.mockImplementation(async () => new Response('{}', { status: 503 }));
    const m = await sync();
    await m.pushCourseProgress('c1', 50, 5, identity);
    const st = m.getCourseProgressStatus('c1');
    expect(st.state).toBe('failed');
    expect(st.reason).toBe('unavailable');
    expect(st.meta?.courseId).toBe('c1');
  });

  it('★ 成功之后没有要说的', async () => {
    const m = await sync();
    await m.pushCourseProgress('c1', 50, 5, identity);
    expect(m.getCourseProgressStatus('c1').state).toBe('synced');
  });

  it('★ 重试推的是同一门课同一个进度', async () => {
    fetchAuthedMock.mockImplementationOnce(async () => new Response('{}', { status: 503 }));
    const m = await sync();
    await m.pushCourseProgress('c7', 80, 8, identity);
    expect(m.getCourseProgressStatus('c7').state).toBe('failed');

    fetchAuthedMock.mockImplementation(async () => new Response(JSON.stringify({ progress: 80, completedLessons: 8 }), { status: 200 }));
    await m.retryCourseProgress('c7');
    expect(m.getCourseProgressStatus('c7').state).toBe('synced');
    const last = fetchAuthedMock.mock.calls[fetchAuthedMock.mock.calls.length - 1] as [string, RequestInit];
    expect(last[0]).toContain('/api/courses/c7/progress');
    expect(JSON.parse(String(last[1].body))).toEqual({ progress: 80, completedLessons: 8 });
  });

  it('★ 换了人之后重试：一次都不发（沿用成长档案那条边界）', async () => {
    fetchAuthedMock.mockImplementationOnce(async () => new Response('{}', { status: 503 }));
    const m = await sync();
    await m.pushCourseProgress('c7', 80, 8, identity);
    identity = 'u2';
    const before = fetchAuthedMock.mock.calls.length;
    await m.retryCourseProgress('c7');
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
    expect(m.getCourseProgressStatus('c1').state).toBe('synced');

    calls[0].resolve(new Response('{}', { status: 503 }));
    await p1;
    expect(m.getCourseProgressStatus('c1').state, '旧的不该把状态拉回失败').toBe('synced');

    const before = calls.length;
    await m.retryCourseProgress('c7');
    expect(calls.length, '没有该重试的东西').toBe(before);
  });
});

describe('多门课各记各的（监督在 b4d749a 上指出）', () => {
  /**
   * 成长档案是**一份**，课程进度是**每门课一条**。上一版用一个全局 tracker，
   * 于是不同课程被当成了同一内容的新版本：
   *
   * ```
   * A 课失败 → B 课成功 → A 的失败与重试候选被一起抹掉（用户再也补不回 A）
   * A、B 并发 → 先发的那门课回来晚 → 被当成过期结果丢掉
   * ```
   *
   * 正确的隔离是 owner + courseId：一门课的结果只影响它自己。
   */
  const sync = () => import('../../services/courseProgressSync');

  it('★ A 课失败之后 B 课成功，不许把 A 的失败抹掉', async () => {
    const m = await sync();
    fetchAuthedMock.mockImplementationOnce(async () => new Response('{}', { status: 503 }));
    await m.pushCourseProgress('A', 10, 1, identity);
    expect(m.getCourseProgressStatus('A').state).toBe('failed');

    fetchAuthedMock.mockImplementation(async () => new Response(JSON.stringify({ progress: 20, completedLessons: 2 }), { status: 200 }));
    await m.pushCourseProgress('B', 20, 2, identity);
    expect(m.getCourseProgressStatus('B').state).toBe('synced');
    expect(m.getCourseProgressStatus('A').state, 'A 的失败被 B 抹掉了').toBe('failed');
  });

  it('★ 重试 A 推的是 A 的内容，B 成功过也不影响', async () => {
    const m = await sync();
    fetchAuthedMock.mockImplementationOnce(async () => new Response('{}', { status: 503 }));
    await m.pushCourseProgress('A', 10, 1, identity);
    fetchAuthedMock.mockImplementation(async () => new Response(JSON.stringify({ progress: 20, completedLessons: 2 }), { status: 200 }));
    await m.pushCourseProgress('B', 20, 2, identity);

    await m.retryCourseProgress('A');
    const last = fetchAuthedMock.mock.calls[fetchAuthedMock.mock.calls.length - 1] as [string, RequestInit];
    expect(last[0]).toContain('/api/courses/A/progress');
    expect(JSON.parse(String(last[1].body))).toEqual({ progress: 10, completedLessons: 1 });
    expect(m.getCourseProgressStatus('A').state).toBe('synced');
  });

  it('★ 两门课并发：先发的那门回来晚也算数，不当过期丢掉', async () => {
    const calls: Array<{ url: string; resolve: (r: Response) => void }> = [];
    fetchAuthedMock.mockImplementation((url: string) => new Promise<Response>(resolve => { calls.push({ url, resolve }); }));
    const m = await sync();

    const pa = m.pushCourseProgress('A', 10, 1, identity);
    const pb = m.pushCourseProgress('B', 20, 2, identity);
    await flushMicrotasks();
    expect(calls).toHaveLength(2);

    calls[1].resolve(new Response(JSON.stringify({ progress: 20, completedLessons: 2 }), { status: 200 }));
    await pb;
    calls[0].resolve(new Response('{}', { status: 503 }));
    await pa;

    expect(m.getCourseProgressStatus('B').state).toBe('synced');
    expect(m.getCourseProgressStatus('A').state, 'A 的结果不是过期，是另一门课').toBe('failed');
  });

  it('★ 同一门课的版本边界仍然成立：旧的迟到不改写新的', async () => {
    const calls: Array<{ resolve: (r: Response) => void }> = [];
    fetchAuthedMock.mockImplementation(() => new Promise<Response>(resolve => { calls.push({ resolve }); }));
    const m = await sync();

    const p1 = m.pushCourseProgress('A', 10, 1, identity);
    const p2 = m.pushCourseProgress('A', 20, 2, identity);
    await flushMicrotasks();
    calls[1].resolve(new Response(JSON.stringify({ progress: 20, completedLessons: 2 }), { status: 200 }));
    await p2;
    calls[0].resolve(new Response('{}', { status: 503 }));
    await p1;
    expect(m.getCourseProgressStatus('A').state).toBe('synced');
  });

  it('★ 换人之后看不到也补不了上一个人的失败', async () => {
    const m = await sync();
    fetchAuthedMock.mockImplementationOnce(async () => new Response('{}', { status: 503 }));
    await m.pushCourseProgress('A', 10, 1, identity);
    expect(m.getCourseProgressStatus('A').state).toBe('failed');

    identity = 'u2';
    expect(m.getCourseProgressStatus('A').state, '这是上一个账号的事').toBe('idle');
    const before = fetchAuthedMock.mock.calls.length;
    await m.retryCourseProgress('A');
    expect(fetchAuthedMock.mock.calls.length).toBe(before);
  });
});
