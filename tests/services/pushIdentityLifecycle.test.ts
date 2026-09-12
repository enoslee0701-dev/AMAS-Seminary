import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 推送注册 / 注销的**身份生命周期**，按 aba724a → 5908dc4 → c1e7a8e 这条线收口验一遍。
 *
 * 要钉住的事实只有一句：**A 发起的操作，绝不能用 B 的登录态执行，也不能记到 B 名下。**
 * 中间有三个 await 会让账号有机会换人：
 *
 * ```
 * requestPermissions()   系统权限弹窗，用户可能在这时切账号 / 登出
 * register()             等插件的 registration 事件（本仓给了 10s 超时）
 * fetchAuthed(...)       真正带登录态发出去的那一下
 * ```
 *
 * 还有注销那一路：本机监听清理与服务端撤销是两件事，各自的失败要分别如实回报。
 *
 * 本文件只用**插件与 fetch 的替身**：不申请真实系统权限、不注册真实设备令牌、
 * 不发真实网络请求、不碰真实账号。真机仍 NOT_RUN。
 */

const removeAllListeners = vi.fn();
const addListener = vi.fn();
const requestPermissions = vi.fn();
const pluginRegister = vi.fn();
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
    register: (...a: unknown[]) => pluginRegister(...a),
    requestPermissions: (...a: unknown[]) => requestPermissions(...a),
    checkPermissions: async () => ({ receive: 'granted' }),
  },
}));
/* ⚠ 这一层把 fetchAuthed 整个替掉了，所以它验的是「调用之前」的守卫。
   `fetchAuthed` **内部**取令牌那一段的换人窗口另有一份用真实实现的用例：
   tests/services/fetchAuthedIdentityWindow.test.ts。 */
vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => fetchAuthedMock(...a),
  getCurrentUser: () => (currentUserId ? { id: currentUserId } : null),
  getAccessToken: () => (currentUserId ? `token-${currentUserId}` : null),
  IdentityChangedError: class IdentityChangedError extends Error {},
}));

const BASE = 'http://backend.test';
/* vitest.config.ts 的 define 把被测代码里的 import.meta.env.VITE_API_BASE_URL
   换成了这个全局；注入要改它（vi.stubEnv 不生效）。 */
const withBackend = () => { (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL = BASE; };

const svc = () => import('../../services/pushService');
const TOKEN = 'device-token-A';

/** 插件在 `when()` 说可以的时候，才把 registration 事件回调出去。 */
const tokenArrivesWhen = (when: () => Promise<void>) => {
  addListener.mockImplementation(async (event: string, cb: (v: unknown) => void) => {
    if (event === 'registration') {
      void when().then(() => cb({ value: TOKEN }));
    }
    return { remove: async () => {} };
  });
};

beforeEach(() => {
  vi.resetModules();
  removeAllListeners.mockReset().mockResolvedValue(undefined);
  addListener.mockReset();
  pluginRegister.mockReset().mockResolvedValue(undefined);
  requestPermissions.mockReset().mockResolvedValue({ receive: 'granted' });
  isNativePlatform.mockReset().mockReturnValue(true);
  fetchAuthedMock.mockReset().mockResolvedValue(new Response('{}', { status: 200 }));
  currentUserId = 'userA';
  withBackend();
  tokenArrivesWhen(async () => {});
});
afterEach(() => { delete (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL; });

const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));

describe('注册：中途换人 / 登出，都不能拿 B 的登录态替 A 发请求', () => {
  it('★ 等系统权限时换了人：带着发起时的身份调，就注册不了（这条原来拦不住）', async () => {
    /* 真实顺序是：界面先 await requestPermission()（系统弹窗，最长的一段等待），
       回来再调 registerWithBackend()。**换人就发生在这中间** ——
       service 进函数才取身份的话，那时当前身份已经是 B，它会心安理得地把
       A 点出来的注册记到 B 名下。所以调用方必须把弹窗之前的身份传进来。 */
    const m = await svc();
    const authOwner = 'userA';
    requestPermissions.mockImplementation(async () => { currentUserId = 'userB'; return { receive: 'granted' }; });
    await m.requestPermission();                       // 弹窗期间换了人
    expect(currentUserId).toBe('userB');

    const ok = await m.registerWithBackend(authOwner);
    expect(fetchAuthedMock, 'A 的令牌不能注册到 B 名下').not.toHaveBeenCalled();
    expect(ok).toBe(false);
  });

  it('★ 不传身份时的老行为：按当前身份走（记在这里，免得以后当成「拦住了」）', async () => {
    const m = await svc();
    requestPermissions.mockImplementation(async () => { currentUserId = 'userB'; return { receive: 'granted' }; });
    await m.requestPermission();
    const ok = await m.registerWithBackend();          // 没告诉它这次属于谁
    expect(ok, '它只知道「现在是 B」，于是按 B 注册').toBe(true);
    expect(fetchAuthedMock).toHaveBeenCalled();
  });

  it('★ 界面是把弹窗之前的身份传下去的', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/ProfileView.tsx', 'utf8');
    expect(src).toContain('const authOwner = getCurrentUser()?.id ?? null;');
    expect(src).toContain('pushRegisterWithBackend(authOwner)');
    expect(src).toContain('pushUnregister(authOwner)');
  });

  it('★ 等插件回令牌时换了人：不注册', async () => {
    tokenArrivesWhen(async () => { currentUserId = 'userB'; });
    const ok = await (await svc()).registerWithBackend();
    expect(fetchAuthedMock).not.toHaveBeenCalled();
    expect(ok).toBe(false);
  });

  it('★ 等令牌时登出了（身份变 null）：同样不注册', async () => {
    tokenArrivesWhen(async () => { currentUserId = null; });
    const ok = await (await svc()).registerWithBackend();
    expect(fetchAuthedMock).not.toHaveBeenCalled();
    expect(ok).toBe(false);
  });

  it('★ 换出去又换回来（A→B→A）：这仍然是 A 的操作，照常注册', async () => {
    tokenArrivesWhen(async () => { currentUserId = 'userB'; currentUserId = 'userA'; });
    const ok = await (await svc()).registerWithBackend();
    expect(ok).toBe(true);
    expect(bodyOf(fetchAuthedMock.mock.calls[0])).toMatchObject({ token: TOKEN });
  });

  it('★ 全程没换人：照常注册，带的是这台设备的令牌', async () => {
    const ok = await (await svc()).registerWithBackend();
    expect(ok).toBe(true);
    const [url] = fetchAuthedMock.mock.calls[0] as [string];
    expect(url).toContain('/api/push/register');
  });

  it('★ 服务端拒绝就是失败，不谎报成功', async () => {
    fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 503 }));
    expect(await (await svc()).registerWithBackend()).toBe(false);
  });
});

describe('注销：中途换人不发请求；本机清理与服务端撤销分别回报', () => {
  it('★ 发起之后就已经换了人：一上来就拒，不做任何撤销动作', async () => {
    const m = await svc();
    const authOwner = 'userA';
    currentUserId = 'userB';
    const r = await m.unregister(authOwner);
    expect(fetchAuthedMock).not.toHaveBeenCalled();
    expect(m.unregisterFailed(r) && r.reason).toBe('identity-changed');
  });

  it('★ 取令牌时换了人：不撤销，回 identity-changed', async () => {
    tokenArrivesWhen(async () => { currentUserId = 'userB'; });
    const m = await svc();
    const r = await m.unregister();
    expect(fetchAuthedMock, '不能拿 B 的登录态撤销 A 的令牌').not.toHaveBeenCalled();
    expect(m.unregisterFailed(r) && r.reason).toBe('identity-changed');
    expect(r.local, '本机监听那一步照样做了，如实回报').toEqual({ attempted: true, ok: true });
  });

  it('★ 登出之后注销：同样不发请求', async () => {
    tokenArrivesWhen(async () => { currentUserId = null; });
    const m = await svc();
    const r = await m.unregister();
    expect(fetchAuthedMock).not.toHaveBeenCalled();
    expect(m.unregisterFailed(r) && r.reason).toBe('identity-changed');
  });

  it('★ 监听移除失败 + 服务端撤销成功：两件事分别说', async () => {
    removeAllListeners.mockRejectedValue(new Error('plugin blew up'));
    const m = await svc();
    const r = await m.unregister();
    expect(r.ok, '服务端确实撤销了').toBe(true);
    expect(r.local).toEqual({ attempted: true, ok: false });
  });

  it('★ 监听移除成功 + 服务端 502：也分别说', async () => {
    fetchAuthedMock.mockResolvedValue(new Response('{}', { status: 502 }));
    const m = await svc();
    const r = await m.unregister();
    expect(m.unregisterFailed(r) && r.reason).toBe('server-error');
    expect(r.local).toEqual({ attempted: true, ok: true });
  });

  it('★ 请求抛异常：撤没撤掉不确定（network），不当成已撤销', async () => {
    fetchAuthedMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const m = await svc();
    const r = await m.unregister();
    expect(m.unregisterFailed(r) && r.reason).toBe('network');
  });

  it('★ 撤销请求带的是这台设备的令牌，且打在 unregister 端点上', async () => {
    const m = await svc();
    const r = await m.unregister();
    expect(r.ok).toBe(true);
    const [url] = fetchAuthedMock.mock.calls[0] as [string];
    expect(url).toContain('/api/push/unregister');
    expect(bodyOf(fetchAuthedMock.mock.calls[0])).toEqual({ token: TOKEN });
  });
});

describe('把发起身份交给 fetchAuthed（内部等待那一段的守卫）', () => {
  it('★ 注册/注销都带上 expectedOwner', async () => {
    const m = await svc();
    await m.registerWithBackend();
    await m.unregister();
    const opts = fetchAuthedMock.mock.calls.map(c => c[2]);
    expect(opts.every(o => o && 'expectedOwner' in o), '两处都要把发起身份传下去').toBe(true);
  });
});
