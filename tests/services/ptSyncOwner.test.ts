import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 口袋神学的跨设备同步：**上报要绑发起时的身份**。
 *
 * ## 缺口
 *
 * `schedulePtStatePush` 是 2000ms 防抖的，而 `flushPush` 定时器触发时
 * **只检查「有没有登录」，不检查是不是同一个人**：
 *
 * ```
 * 甲在用 → 状态变化排进防抖队列 → 2 秒内甲登出、乙登录
 * → 定时器触发 → 拿**乙的**令牌 PUT /api/pt/state，body 里是**甲的**状态
 * → 服务端那一行是按人存的 → 甲的 XP / 连续天数 / 灵修札记覆盖掉乙的
 * ```
 *
 * 这行是跨设备备份，所以后果会跟着乙到别的设备上。札记里是私人反思，
 * 不只是进度数字。
 *
 * 同一个仓里 `growthSyncService` 早就做对了（`pendingOwner` + flush 时比对），
 * 讲道笔记、评估档案也都做过同样的归属绑定。**只有这一处漏了。**
 *
 * 本机 fixture：authService 整块替掉，不连后端、不碰真实身份。
 */

let currentUser: { id: string } | null = { id: 'u1' };
const fetchAuthedMock = vi.fn();

vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => fetchAuthedMock(...a),
  getAccessToken: () => (currentUser ? `token-${currentUser.id}` : null),
  getCurrentUser: () => currentUser,
}));

const BASE = 'http://backend.test';
const withBackend = () => {
  (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as unknown as { env: Record<string, string> }).env ??= {}).VITE_API_BASE_URL = BASE;
};

const load = () => import('../../services/ptSyncService');

const STATE = (xp: number) => ({
  xp, streak: { current: 1, longest: 1, lastDate: '2026-09-12' },
  progress: {}, badges: [], favorites: [], journal: [], onboarded: true,
}) as never;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  currentUser = { id: 'u1' };
  fetchAuthedMock.mockReset();
  fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 200 }));
  withBackend();
});
afterEach(() => { vi.useRealTimers(); });

describe('防抖期间换了人', () => {
  it('★ 甲的状态不许用乙的身份上报', async () => {
    const m = await load();
    m.schedulePtStatePush(STATE(120), 2000);

    currentUser = { id: 'u2' };          // 2 秒内换了人
    await vi.advanceTimersByTimeAsync(2100);

    expect(fetchAuthedMock).not.toHaveBeenCalled();
  });

  it('★ 登出了也不许上报', async () => {
    const m = await load();
    m.schedulePtStatePush(STATE(120), 2000);
    currentUser = null;
    await vi.advanceTimersByTimeAsync(2100);
    expect(fetchAuthedMock).not.toHaveBeenCalled();
  });

  it('★ 还是同一个人：照常上报，内容一字不差', async () => {
    const m = await load();
    m.schedulePtStatePush(STATE(120), 2000);
    await vi.advanceTimersByTimeAsync(2100);

    expect(fetchAuthedMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchAuthedMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/pt/state');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body)).state.xp).toBe(120);
  });

  it('★ 丢掉的那次不会顺延到下一个人头上', async () => {
    const m = await load();
    m.schedulePtStatePush(STATE(120), 2000);
    currentUser = { id: 'u2' };
    await vi.advanceTimersByTimeAsync(2100);
    expect(fetchAuthedMock).not.toHaveBeenCalled();

    // 乙自己的变化照常上报，且上报的是乙的数
    m.schedulePtStatePush(STATE(7), 2000);
    await vi.advanceTimersByTimeAsync(2100);
    expect(fetchAuthedMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String((fetchAuthedMock.mock.calls[0] as [string, RequestInit])[1].body)).state.xp).toBe(7);
  });
});

describe('取回服务端那份 · 身份口径', () => {
  it('★ 服务层给得出「这份是谁的」，好让界面在合并前核一次', async () => {
    const m = await load();
    expect(typeof m.ptSyncIdentity).toBe('function');
    expect(m.ptSyncIdentity()).toBe('u1');
    currentUser = null;
    expect(m.ptSyncIdentity()).toBeNull();
  });

  it('★ 源码级：取回之后合并之前，界面要核对身份没变', async () => {
    /* 服务端那份是按人存的。取回到合并之间换了人，就会把甲的 XP / 札记
       合进乙的本机状态。这条读源码钉住接线；运行时那半由上面的防抖用例覆盖。 */
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/PocketTheology/PocketTheologyView.tsx', 'utf8');
    expect(src).toContain('ptSyncIdentity');
  });
});
