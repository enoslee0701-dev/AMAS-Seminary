import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 关掉推送时，**哪些事是已知的**。
 *
 * 监督在 5908dc4 上指出两条：
 *
 * ```
 * ① removeAllListeners 抛异常被直接吞掉，界面却一律说「这台设备已停止接收」
 *    —— 监听可能压根没移除；何况**移除 JS 监听 ≠ 系统不再展示通知**
 * ② isSupported() 自己抛异常时被当成「非原生环境、从来没注册过」→ ok: true
 *    —— 检测失败不能推出「没注册过」
 * ```
 *
 * 还有一条要一起核：`register()` / `unregister()` 内部 await 之后才发
 * `fetchAuthed` —— 那时账号可能已经换人，等于拿 B 的登录态执行 A 的操作。
 * 身份守卫不能只留在界面层。
 *
 * 本测试只用插件替身的异常分支，**不申请真实系统权限、不发真实网络请求**。
 */

const removeAllListeners = vi.fn();
const addListener = vi.fn();
const isNativePlatform = vi.fn();
const fetchAuthedMock = vi.fn();
let currentUserId: string | null = 'userA';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => isNativePlatform(), getPlatform: () => 'ios' },
}));
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    removeAllListeners: (...a: unknown[]) => removeAllListeners(...a),
    addListener: (...a: unknown[]) => addListener(...a),
    register: async () => {},
    requestPermissions: async () => ({ receive: 'granted' }),
    checkPermissions: async () => ({ receive: 'granted' }),
  },
}));
vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => fetchAuthedMock(...a),
  getCurrentUser: () => (currentUserId ? { id: currentUserId } : null),
  getAccessToken: () => 'token',
}));

const svc = () => import('../../services/pushService');

const BASE = 'http://backend.test';
/* ⚠ vitest.config.ts 里有一条 define：被测代码里的
   `import.meta.env.VITE_API_BASE_URL` 会被替换成
   `globalThis.__TEST_VITE_API_BASE_URL`。所以要注入的是**那个全局**，
   改 import.meta.env 或 vi.stubEnv 都不管用（实测拿到的仍是 not-configured）。 */
const withBackend = () => { (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL = BASE; };

/** 让 register() 立刻拿到一个令牌：注册事件监听一挂上就回调。 */
const tokenArrives = (token = 'device-token-1') => {
  addListener.mockImplementation(async (event: string, cb: (v: unknown) => void) => {
    if (event === 'registration') setTimeout(() => cb({ value: token }), 0);
    return { remove: async () => {} };
  });
};

beforeEach(() => {
  vi.resetModules();
  removeAllListeners.mockReset().mockResolvedValue(undefined);
  addListener.mockReset();
  isNativePlatform.mockReset().mockReturnValue(true);
  fetchAuthedMock.mockReset().mockResolvedValue(new Response('{}', { status: 200 }));
  currentUserId = 'userA';
  withBackend();
  tokenArrives();
});
afterEach(() => { delete (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL; });

describe('本机清理与服务端撤销要分开回报', () => {
  it('★ 监听移除失败时如实标出来，不一口咬定本机已停止接收', async () => {
    removeAllListeners.mockRejectedValue(new Error('plugin blew up'));
    const r = await (await svc()).unregister();
    expect(r.local.attempted).toBe(true);
    expect(r.local.ok, '移除失败就得是 false').toBe(false);
  });

  it('★ 监听移除成功也只说「监听已移除」这一件事', async () => {
    const r = await (await svc()).unregister();
    expect(r.local).toEqual({ attempted: true, ok: true });
  });
});

describe('平台检测失败不能当成「从来没注册过」', () => {
  it('★ isSupported 抛异常 → 不是 ok: true', async () => {
    isNativePlatform.mockImplementation(() => { throw new Error('capacitor exploded'); });
    const r = await (await svc()).unregister();
    expect(r.ok, '检测失败推不出「没注册过」').toBe(false);
    const m = await svc();
    expect(m.unregisterFailed(r) && r.reason).toBe('platform-unknown');
    expect(r.local.attempted, '连能不能清理都不知道').toBe(false);
  });
});

describe('await 之后换了账号：不许拿 B 的登录态执行 A 的操作', () => {
  it('★ unregister 中途换人就不发请求', async () => {
    /* 令牌回来之前把账号换掉 —— 这正是 fetchAuthed 会带上 B 的登录态的时刻。 */
    addListener.mockImplementation(async (event: string, cb: (v: unknown) => void) => {
      if (event === 'registration') setTimeout(() => { currentUserId = 'userB'; cb({ value: 'device-token-1' }); }, 0);
      return { remove: async () => {} };
    });
    const r = await (await svc()).unregister();
    expect(fetchAuthedMock, '不能在 B 的身份下替 A 撤销').not.toHaveBeenCalled();
    expect(r.ok).toBe(false);
    const m = await svc();
    expect(m.unregisterFailed(r) && r.reason).toBe('identity-changed');
  });

  it('★ registerWithBackend 中途换人也不发请求', async () => {
    addListener.mockImplementation(async (event: string, cb: (v: unknown) => void) => {
      if (event === 'registration') setTimeout(() => { currentUserId = 'userB'; cb({ value: 'device-token-1' }); }, 0);
      return { remove: async () => {} };
    });
    const ok = await (await svc()).registerWithBackend();
    expect(fetchAuthedMock).not.toHaveBeenCalled();
    expect(ok).toBe(false);
  });

  it('★ 没换人就照常发出去（这条不受影响）', async () => {
    const r = await (await svc()).unregister();
    expect(fetchAuthedMock).toHaveBeenCalled();
    const [url, init] = fetchAuthedMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/push/unregister');
    expect(JSON.parse(String(init.body))).toEqual({ token: 'device-token-1' });
    expect(r.ok).toBe(true);
  });
});
