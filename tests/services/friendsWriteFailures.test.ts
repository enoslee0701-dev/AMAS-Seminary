import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { failed } from '../../services/apiResult';
import { didNotHappen } from '../../services/writeOutcome';

/**
 * 好友关系四个写入口的失败原因，以及 **409 不是失败**。
 *
 * ## 缺口
 *
 * `friendsService` 的写入口全是 `return null` / `return false`，界面只能说
 * 「请求失败」「接受失败」「操作失败」。而这个域的后端**有明确的 409 语义**：
 *
 * ```
 * backend/src/routes/friends.ts:101   409 Already friends.
 * backend/src/routes/friends.ts:104   409 Request already pending.
 * ```
 *
 * 于是最难受的一条：申请发出去了、服务器也写了，但响应在路上丢了 ——
 * 界面回滚成「未申请」并说「请求失败」；用户再点一次，这次拿到 **409**
 * （申请已在），界面**还是**说「请求失败」。申请明明在，却被告知两次失败。
 *
 * 409 在这里是「你要的状态已经达成」，应当照实说，而不是当失败。
 *
 * 本机 fixture：fetch 替身，不连后端。
 */

const BASE = 'http://backend.test';
const withBackend = () => {
  (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as unknown as { env: Record<string, string> }).env ??= {}).VITE_API_BASE_URL = BASE;
};

vi.mock('../../services/authService', () => ({
  fetchAuthed: (url: string, init?: RequestInit) => (globalThis.fetch as typeof fetch)(url, init),
  getAccessToken: () => 'tok',
}));

const originalFetch = globalThis.fetch;
const respond = (body: string, status = 200) => {
  globalThis.fetch = vi.fn(async () => new Response(body, {
    status, headers: { 'content-type': 'application/json' },
  })) as unknown as typeof fetch;
};
const netFail = () => {
  globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
};

beforeEach(() => { vi.resetModules(); withBackend(); });
afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); });

const svc = () => import('../../services/friendsService');

describe('发好友申请', () => {
  it('★ 成功时把 requestId 带回来', async () => {
    respond(JSON.stringify({ id: 'req-1' }), 201);
    const r = await (await svc()).sendFriendRequest('u2');
    expect(failed(r)).toBe(false);
    if (!failed(r)) expect(r.data.requestId).toBe('req-1');
  });

  it('★ 409「申请已在」不是失败，但**不含方向** —— 不许当成「我发的」', async () => {
    /* pendingBetween 查的是任一方向（staging/friendStore.ts），
       所以这句话也可能是「对方先给你发了申请」。 */
    respond(JSON.stringify({ error: 'Request already pending.' }), 409);
    const r = await (await svc()).sendFriendRequest('u2');
    expect(failed(r)).toBe(false);
    if (!failed(r)) {
      expect(r.data.conflict).toBe(true);
      expect(r.data.conflictKind).toBe('request-exists');
      expect(r.data.requestId).toBeUndefined();     // 没有 id，不能假装建成了
    }
  });

  it('★ 409「已经是好友」同样不是失败', async () => {
    respond(JSON.stringify({ error: 'Already friends.' }), 409);
    const r = await (await svc()).sendFriendRequest('u2');
    expect(failed(r)).toBe(false);
    if (!failed(r)) expect(r.data.conflictKind).toBe('already-friends');
  });

  it('★ 409 但 body 认不出：保留未知，不猜', async () => {
    respond(JSON.stringify({ error: '别的什么话' }), 409);
    const r = await (await svc()).sendFriendRequest('u2');
    expect(failed(r)).toBe(false);
    if (!failed(r)) {
      expect(r.data.conflict).toBe(true);
      expect(r.data.conflictKind).toBe('unknown');
    }
  });

  it('★ 409 连 body 都没有：一样是未知', async () => {
    globalThis.fetch = vi.fn(async () => new Response('', { status: 409 })) as unknown as typeof fetch;
    const r = await (await svc()).sendFriendRequest('u2');
    expect(failed(r)).toBe(false);
    if (!failed(r)) expect(r.data.conflictKind).toBe('unknown');
  });

  it('★ 403 是真失败，且分得出原因', async () => {
    respond('{}', 403);
    const r = await (await svc()).sendFriendRequest('u2');
    expect(failed(r)).toBe(true);
    if (failed(r)) expect(r.reason).toBe('forbidden');
  });

  it('★ 连不上：算结果不明，不能断言没发出去', async () => {
    netFail();
    const r = await (await svc()).sendFriendRequest('u2');
    expect(failed(r)).toBe(true);
    if (failed(r)) {
      expect(r.reason).toBe('network');
      expect(didNotHappen(r.reason)).toBe(false);
    }
  });

  it('★ 200 但响应里没有 id：算结果不明，不当成功', async () => {
    respond('null');
    const r = await (await svc()).sendFriendRequest('u2');
    expect(failed(r)).toBe(true);
    if (failed(r)) expect(r.reason).toBe('server-error');
  });
});

describe('接受 / 拒绝 / 撤回 / 解除', () => {
  it('★ 接受成功才算接受', async () => {
    respond(JSON.stringify({ ok: true }));
    const r = await (await svc()).acceptFriendRequest('req-1');
    expect(failed(r)).toBe(false);
    if (!failed(r)) expect(r.data.accepted).toBe(true);
  });

  it('★ 接受遇到 404：申请已经不在了，**不等于成为好友**', async () => {
    /* 实查后端 accept 分支只有 401/404/403/200/502，**没有 409** ——
       那里的注释说「下一次 accept 会返回 409 可自愈」，与实现对不上，不照抄。 */
    respond(JSON.stringify({ error: 'Request not found.' }), 404);
    const r = await (await svc()).acceptFriendRequest('req-1');
    expect(failed(r)).toBe(false);
    if (!failed(r)) {
      expect(r.data.accepted).toBe(false);
      expect(r.data.gone).toBe(true);
    }
  });

  it('★ 接受被 403 拒绝：是失败，说得出原因', async () => {
    respond('{}', 403);
    const r = await (await svc()).acceptFriendRequest('req-1');
    expect(failed(r) && r.reason).toBe('forbidden');
  });

  it('★ 拒绝申请：503 是结果不明', async () => {
    respond('{}', 503);
    const r = await (await svc()).rejectFriendRequest('req-1');
    expect(failed(r)).toBe(true);
    if (failed(r)) expect(didNotHappen(r.reason)).toBe(false);
  });

  it('★ 撤回申请：404 当作已经不在了，不报失败', async () => {
    /* 撤回一个已经不存在的申请，结果就是「它不在了」—— 与用户要的状态一致。 */
    respond('{}', 404);
    const r = await (await svc()).cancelFriendRequest('req-1');
    expect(failed(r)).toBe(false);
  });

  it('★ 解除好友：404 同理，已经不是好友了', async () => {
    respond('{}', 404);
    const r = await (await svc()).unfriend('u2');
    expect(failed(r)).toBe(false);
  });

  it('★ 解除好友：401 是真失败', async () => {
    respond('{}', 401);
    const r = await (await svc()).unfriend('u2');
    expect(failed(r) && r.reason).toBe('unauthorized');
  });
});
