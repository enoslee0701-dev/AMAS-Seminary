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

vi.mock('../../services/supabaseAuth', () => ({
  supabaseEnabled: true,
  supabase: null,
  currentSession: async () => (sessionUserId ? { user: { id: sessionUserId } } : null),
  /* 取令牌要等一会儿 —— 真实里就是 SDK 在刷新 / 读会话。 */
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
