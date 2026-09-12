import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * **真实 `fetchAuthed`** 在「等令牌」那一段里换了账号会怎样。
 *
 * 之前 push 那批用例把 `fetchAuthed` 整个替身掉了 —— 守卫只验到「调用之前」。
 * 可真实调用链里还有一段等待在**调用之后**：
 *
 * ```
 * fetchAuthed()
 *   → ensureFreshAccessToken()        ← Supabase 路径会 await SDK 取会话；
 *                                        非 Supabase 路径过期时 await refresh()
 *   → fetch(…, Authorization: Bearer <那一刻拿到的 token>)
 *   → 401 时再 refresh() + 重发一次    ← 又一段等待
 * ```
 *
 * 账号要是在这两段等待里变了，请求仍会带着**取到的那个**令牌发出去，
 * 而调用方在调用前核过的身份已经不是当前身份了。
 *
 * 这一条只用**网络替身**（覆盖 globalThis.fetch）+ **真实 fetchAuthed**；
 * 不使用真实凭据、不连真实网络、不碰真实账号。
 */

let sessionUserId: string | null = 'userA';
let tokenGate: Promise<void> = Promise.resolve();
/** 每次读会话都记一笔：用来验「令牌与身份是不是同一次快照」。 */
const sessionReads: Array<string | null> = [];

vi.mock('../../services/supabaseAuth', () => ({
  supabaseEnabled: true,
  supabase: null,
  currentSession: async () => {
    await tokenGate;
    sessionReads.push(sessionUserId);
    return sessionUserId ? { user: { id: sessionUserId }, access_token: `token-${sessionUserId}` } : null;
  },
  accessToken: async () => { await tokenGate; return sessionUserId ? `token-${sessionUserId}` : null; },
  currentUser: async () => (sessionUserId ? { id: sessionUserId } : null),
  signIn: async () => ({}),
  signUp: async () => ({}),
  signOut: async () => {},
  fetchRoles: async () => [],
}));

const svc = () => import('../../services/authService');
const calls: Array<{ url: string; auth: string | null }> = [];

beforeEach(() => {
  vi.resetModules();
  calls.length = 0;
  sessionReads.length = 0;
  sessionUserId = 'userA';
  tokenGate = Promise.resolve();
  (globalThis as unknown as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers ?? {});
    calls.push({ url: String(input), auth: headers.get('authorization') });
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
});
afterEach(() => { vi.restoreAllMocks(); });

describe('等令牌的那一段里换了账号', () => {
  it('★ 复现：请求仍带着发起时那个账号的令牌发出去', async () => {
    let release: () => void = () => {};
    tokenGate = new Promise<void>(r => { release = r; });

    const m = await svc();
    const p = m.fetchAuthed('http://backend.test/api/push/register', { method: 'POST' });

    /* 令牌还没拿到，账号已经换了。 */
    sessionUserId = 'userB';
    release();
    await p;

    expect(calls).toHaveLength(1);
    /* 这里如实记录**当前实现的事实**：带的是取到那一刻的令牌。 */
    expect(calls[0].auth).toBe('Bearer token-userB');
  });

  it('★ 带上 expectedOwner 时：身份变了就不发请求', async () => {
    let release: () => void = () => {};
    tokenGate = new Promise<void>(r => { release = r; });

    const m = await svc();
    const p = m.fetchAuthed(
      'http://backend.test/api/push/register',
      { method: 'POST' },
      { expectedOwner: 'userA' },
    );
    sessionUserId = 'userB';
    release();

    await expect(p).rejects.toMatchObject({ name: 'IdentityChangedError' });
    expect(calls, '一条都不该发出去').toHaveLength(0);
  });

  it('★ 没换人时 expectedOwner 不挡路', async () => {
    const m = await svc();
    const res = await m.fetchAuthed(
      'http://backend.test/api/push/unregister',
      { method: 'POST' },
      { expectedOwner: 'userA' },
    );
    expect(res.status).toBe(200);
    expect(calls[0].auth).toBe('Bearer token-userA');
  });

  it('★ 不传 expectedOwner 的老调用方行为不变', async () => {
    const m = await svc();
    const res = await m.fetchAuthed('http://backend.test/api/courses/progress');
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
  });
});


describe('令牌与身份必须来自同一次会话快照（监督在 f626278 上指出）', () => {
  it('★ 反例：取到 B 的令牌之后身份又晃回 A —— owner 检查不能因此放行', async () => {
    /* 时序：等待中身份变 B（这一刻取到 token-userB）→ 随即又变回 A
       → 如果 owner 是在**第二次**读身份时才取，检查会通过，
       可 header 里带的是 B 的令牌。 */
    let release: () => void = () => {};
    tokenGate = new Promise<void>(r => { release = r; });

    const m = await svc();
    const p = m.fetchAuthed(
      'http://backend.test/api/push/unregister',
      { method: 'POST' },
      { expectedOwner: 'userA' },
    );

    sessionUserId = 'userB';
    release();
    await Promise.resolve();
    sessionUserId = 'userA';          // 又晃回来

    let sent = true;
    try { await p; } catch { sent = false; }

    if (sent) {
      expect(calls[0].auth, '放行了就必须是 A 的令牌，不能是 B 的').toBe('Bearer token-userA');
    } else {
      expect(calls, '拦下了就一条都不该发').toHaveLength(0);
    }
  });

  it('★ 令牌与身份出自同一次读会话（不再分两次各读一遍）', async () => {
    const m = await svc();
    await m.fetchAuthed('http://backend.test/api/x', {}, { expectedOwner: 'userA' });
    expect(sessionReads.length, '一次请求只读一次会话快照').toBe(1);
  });
});

describe('401 之后的重发：第一次请求已经出去了', () => {
  /**
   * 先把**当前实现的事实**说清楚：AUTH-M7 之后后端不再签发 token，
   * `performRefresh()` 一律 `clear()` 并返回 null。所以 401 之后
   * `fetchAuthed` 直接把那个 401 交回调用方，**根本不会重发** ——
   * 「刷新期间换人导致重发被拦」这条路径今天走不到。
   *
   * 那守卫还留着做什么：万一以后 refresh 又能签出 token，重发就会发生；
   * 到那时**第一次请求已经出去了**，结果只能算「不确定」，
   * 不能沿用发送前那句「一个字节都没发 / 确定没做」。
   * 下面两条把「现在的事实」和「语义约定」分别钉住。
   */
  it('★ 现在的事实：401 之后不重发，原样把 401 交回去（没有第二条请求）', async () => {
    let first = true;
    (globalThis as unknown as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers ?? {});
      calls.push({ url: String(input), auth: headers.get('authorization') });
      if (first) { first = false; sessionUserId = 'userB'; return new Response('{}', { status: 401 }); }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const m = await svc();
    const res = await m.fetchAuthed(
      'http://backend.test/api/push/unregister',
      { method: 'POST' },
      { expectedOwner: 'userA' },
    );
    expect(res.status).toBe(401);
    expect(calls, '只发了第一条；refresh 拿不到新 token 就不会重发').toHaveLength(1);
  });

  it('★ 语义约定：发送前拦下 firstRequestSent=false；发送后拦下必须是 true', async () => {
    const m = await svc();
    const before = new m.IdentityChangedError('userA', 'userB', false);
    const after = new m.IdentityChangedError('userA', 'userB', true);
    expect(before.firstRequestSent).toBe(false);
    expect(after.firstRequestSent).toBe(true);
    /* 措辞也分开：发送后那条不许说成「没发出去」。 */
    expect(before.message).toContain('before');
    expect(after.message).toContain('after');
  });

  it('★ 发送之前就拦下的那种，firstRequestSent 为 false', async () => {
    let release: () => void = () => {};
    tokenGate = new Promise<void>(r => { release = r; });
    const m = await svc();
    const p = m.fetchAuthed('http://backend.test/api/y', {}, { expectedOwner: 'userA' });
    sessionUserId = 'userB';
    release();
    await expect(p).rejects.toMatchObject({ name: 'IdentityChangedError', firstRequestSent: false });
    expect(calls).toHaveLength(0);
  });
});
