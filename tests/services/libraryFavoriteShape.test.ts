import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { failed } from '../../services/apiResult';
import { didNotHappen } from '../../services/writeOutcome';

/**
 * 图书馆收藏：2xx 也要确认答复可用。
 *
 * `toggleFavorite` 在 2xx 之后直接读 `body.favorited`。body 是 `null` 或读不出来时
 * 会抛，被**外层** catch 接住 → 归成 `network` → 界面说「连不上服务器」。
 * 可服务端明明答了 200 —— 归因说反了，而且收藏**可能已经切过去了**，
 * 不该按「明确没做」处理（判据见 services/writeOutcome.ts；同 e240 那条教训）。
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

beforeEach(() => { vi.resetModules(); withBackend(); });
afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); });

const svc = () => import('../../services/libraryService');

describe('toggleFavorite 的响应确认', () => {
  it('★ 正常答复：照常给出结果', async () => {
    respond(JSON.stringify({ favorited: true, count: 3 }));
    const r = await (await svc()).toggleFavorite('b1');
    expect(failed(r)).toBe(false);
    if (!failed(r)) expect(r.data.favorited).toBe(true);
  });

  it('★ 200 + body 是 null：不当成功', async () => {
    respond('null');
    const r = await (await svc()).toggleFavorite('b1');
    expect(failed(r)).toBe(true);
  });

  it('★ 200 + 缺 favorited：不当成功', async () => {
    respond(JSON.stringify({ count: 3 }));
    const r = await (await svc()).toggleFavorite('b1');
    expect(failed(r)).toBe(true);
  });

  it('★ 这些都算「结果不明」，不是「连不上」，也不许断言没切过去', async () => {
    respond('null');
    const r = await (await svc()).toggleFavorite('b1');
    expect(failed(r)).toBe(true);
    if (failed(r)) {
      expect(r.reason).not.toBe('network');      // 服务端明明答了 200
      expect(didNotHappen(r.reason)).toBe(false); // 可能已经切过去了
    }
  });

  it('★ 真的连不上时才说连不上', async () => {
    globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    const r = await (await svc()).toggleFavorite('b1');
    expect(failed(r) && r.reason).toBe('network');
  });
});
