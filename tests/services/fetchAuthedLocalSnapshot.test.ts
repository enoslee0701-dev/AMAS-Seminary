import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * `authSnapshot()` 的**非 Supabase 分支**（本机旧令牌那条路）。
 *
 * 那一支现在是：
 *
 * ```
 * const access = await ensureFreshAccessToken();     ← 先读令牌（localStorage）
 * return { access, owner: getCurrentUser()?.id };    ← await 之后才读身份
 * ```
 *
 * 中间隔着一个 await —— 令牌与身份**还是两次读**。监督点名要验的就是这条缝：
 * 令牌读到的是 B 的（localStorage 里遗留的旧 JWT 还读得出来），
 * 随后身份被换回 A，`expectedOwner: 'userA'` 的检查就会放行，
 * 而请求带的是 **B 的令牌**。
 *
 * 用**合成的未过期 JWT**（自己拼的 base64，不是真凭据）+ localStorage 直接构造，
 * 不连网、不用真实凭据、不恢复任何登录/刷新能力。
 */

vi.mock('../../services/supabaseAuth', () => ({
  supabaseEnabled: false,           // ← 走本机那条路
  supabase: null,
  currentSession: async () => null,
  accessToken: async () => null,
  currentUser: async () => null,
  fetchProfile: async () => null,
  fetchRoles: async () => [],
}));

const svc = () => import('../../services/authService');
const calls: Array<{ auth: string | null }> = [];

/** 合成一个未过期的 JWT（只有 exp 有意义，签名是占位）。 */
const jwtFor = (who: string) => {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: who, exp })}.sig-${who}`;
};

const setStored = (userId: string | null, token: string | null) => {
  if (userId) localStorage.setItem('amas_user', JSON.stringify({ id: userId, name: userId }));
  else localStorage.removeItem('amas_user');
  if (token) localStorage.setItem('amas_access_token', JSON.stringify(token));
  else localStorage.removeItem('amas_access_token');
};

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  calls.length = 0;
  (globalThis as unknown as { fetch: typeof fetch }).fetch = (async (_i: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers ?? {});
    calls.push({ auth: headers.get('authorization') });
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
});
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('本机令牌这条路：令牌与身份也必须同源', () => {
  it('★ 反例：令牌读到 B、随后身份换回 A —— 不许拿着 B 的令牌放行', async () => {
    const tokenB = jwtFor('userB');
    setStored('userB', tokenB);                 // 此刻存的是 B 的身份 + B 的令牌

    const m = await svc();
    const p = m.fetchAuthed('http://backend.test/api/x', {}, { expectedOwner: 'userA' });
    /* 令牌已经读出来了（B 的），这一刻把身份换回 A —— 就卡在那个 await 上。 */
    setStored('userA', tokenB);

    let sent = true;
    try { await p; } catch { sent = false; }

    if (sent) {
      expect(calls[0].auth, '放行了就必须是 A 的令牌').not.toBe(`Bearer ${tokenB}`);
    } else {
      expect(calls, '拦下了就一条都不该发').toHaveLength(0);
    }
  });

  it('★ 监督那条反例：await 间把 token 与 user **一起**换成 A，也不许发出 B 的令牌', async () => {
    /* event0fac-local-probe：起点是 B 的身份 + B 的未过期 JWT，
       expectedOwner 传 A，等待中把 localStorage 里的 token 与 user 同时换成 A。
       旧实现里令牌已经读成 B、身份读到 A → 放行并发出 B 的令牌。 */
    const tokenB = jwtFor('userB');
    const tokenA = jwtFor('userA');
    setStored('userB', tokenB);

    const m = await svc();
    const p = m.fetchAuthed('http://backend.test/api/probe', {}, { expectedOwner: 'userA' });
    setStored('userA', tokenA);                 // token 与 user 一起换

    let sent = true;
    try { await p; } catch { sent = false; }

    expect(calls.some(c => c.auth === `Bearer ${tokenB}`), 'B 的令牌一个字节都不该发出去').toBe(false);
    if (sent) expect(calls[0].auth).toBe(`Bearer ${tokenA}`);
    else expect(calls).toHaveLength(0);
  });

  it('★ 同一个人、令牌没过期：照常发，带的是他自己的令牌', async () => {
    const tokenA = jwtFor('userA');
    setStored('userA', tokenA);
    const m = await svc();
    const res = await m.fetchAuthed('http://backend.test/api/y', {}, { expectedOwner: 'userA' });
    expect(res.status).toBe(200);
    expect(calls[0].auth).toBe(`Bearer ${tokenA}`);
  });

  it('★ exp 解不出来的令牌：不许照发 —— 按旧语义走刷新并清掉', async () => {
    /* 旧 ensureFreshAccessToken：exp 为 null 就 refresh()，而本版 performRefresh
       一律 clear() 返回 null → 结果是**不带 Authorization 发出去**，
       并且 localStorage 里那份被清掉。同快照的改法不能把这条放宽成「照发」。 */
    localStorage.setItem('amas_user', JSON.stringify({ id: 'userA' }));
    localStorage.setItem('amas_access_token', JSON.stringify('这不是-JWT'));

    const m = await svc();
    const res = await m.fetchAuthed('http://backend.test/api/broken', {}, { expectedOwner: 'userA' });
    expect(res.status).toBe(200);
    expect(calls[0].auth, '解不出 exp 的令牌不能当成可用').toBeNull();
    expect(localStorage.getItem('amas_access_token'), '按旧语义应当被清掉').toBeNull();
  });

  it('★ 已过期 / 快过期的令牌：同样不照发', async () => {
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const expired = `${b64({ alg: 'none' })}.${b64({ sub: 'userA', exp: Math.floor(Date.now() / 1000) - 10 })}.sig`;
    localStorage.setItem('amas_user', JSON.stringify({ id: 'userA' }));
    localStorage.setItem('amas_access_token', JSON.stringify(expired));

    const m = await svc();
    await m.fetchAuthed('http://backend.test/api/expired', {}, { expectedOwner: 'userA' });
    expect(calls[0].auth).toBeNull();
  });

  it('★ 刷新失败清掉缓存 ≠ 换了账号：不许误报成 IdentityChanged', async () => {
    /* clear() 会把 amas_user 一起删掉，那是我们自己擦的。
       身份读不到时回落到进函数时那一个，只有读到**另一个 id** 才算换人。 */
    localStorage.setItem('amas_user', JSON.stringify({ id: 'userA' }));
    localStorage.setItem('amas_access_token', JSON.stringify('坏令牌'));
    const m = await svc();
    await expect(
      m.fetchAuthed('http://backend.test/api/w', {}, { expectedOwner: 'userA' }),
    ).resolves.toMatchObject({ status: 200 });
  });

  it('★ 刷新期间真换了人（读到另一个 id）：照样拦', async () => {
    localStorage.setItem('amas_user', JSON.stringify({ id: 'userA' }));
    localStorage.setItem('amas_access_token', JSON.stringify('坏令牌'));
    const m = await svc();
    const p = m.fetchAuthed('http://backend.test/api/v', {}, { expectedOwner: 'userA' });
    localStorage.setItem('amas_user', JSON.stringify({ id: 'userB' }));
    await expect(p).rejects.toMatchObject({ name: 'IdentityChangedError' });
    expect(calls).toHaveLength(0);
  });

  it('★ 不传 expectedOwner 的老调用方，行为不变', async () => {
    setStored('userB', jwtFor('userB'));
    const m = await svc();
    const res = await m.fetchAuthed('http://backend.test/api/z');
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
  });
});
