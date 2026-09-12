import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 共享阅读位置的失败分档：**429 不是服务故障**。
 *
 * 后端 PUT 这条路挂着 `sessionCommandLimiter`（`backend/src/middleware/rateLimit.ts`：
 * 60 秒窗口、非 test 环境每人 30 次）。`classify()` 原来没有 429 这一档，
 * 它带着 `code: 'RATE_LIMITED'` 的响应体会落进 `UNAVAILABLE` ——
 * 界面于是把「这一分钟你发得太多了」说成「服务端数据集或数据库故障」。
 *
 * 「同步我的位置」开着时这一路会真的走到（主持人翻页即发布），
 * 所以这一档必须分得出来：用户要知道**过一会儿可以再打开**，而不是以为服务挂了。
 *
 * 走真实的 `roomReadingService`，只把 `fetchAuthed` 换掉。不连任何服务器。
 */

const BASE = 'https://api.example.test';
const authedMock = vi.fn();
vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => authedMock(...a),
}));

const resp = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.resetModules();
  (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as unknown as { env: Record<string, string> }).env ??= {} as never).VITE_API_BASE_URL = BASE;
  authedMock.mockReset();
});
afterEach(() => {
  delete (globalThis as Record<string, unknown>).__TEST_VITE_API_BASE_URL;
  ((import.meta as unknown as { env: Record<string, string> }).env ??= {} as never).VITE_API_BASE_URL = '';
});

const publish = async () => {
  const m = await import('../../services/roomReadingService');
  return m.publishReadingPosition('bible_reading', '约翰福音', 3, { verse: 16, expectedRevision: 7 });
};

describe('PUT 失败的分档要对得上服务端真实答复', () => {
  it('★ 429 + RATE_LIMITED：分成 RATE_LIMITED，不是「服务故障」', async () => {
    authedMock.mockResolvedValue(resp(429, { error: 'Too many session commands.', code: 'RATE_LIMITED' }));
    const r = await publish();
    expect(r.ok).toBe(false);
    expect(r.code).toBe('RATE_LIMITED');
  });

  it('★ 409 仍是 CONFLICT（并带回服务端给的最新状态）', async () => {
    authedMock.mockResolvedValue(resp(409, {
      position: { book: '罗马书', chapter: 8, verse: null, revision: 9, updatedAt: 1, updatedByName: null },
      capabilities: { canPublish: true },
      serverTime: 1,
    }));
    const r = await publish();
    expect(r.code).toBe('CONFLICT');
    expect(r.state?.position?.book).toBe('罗马书');
  });

  it('★ 403 → FORBIDDEN · 400 → INVALID · 503 → UNAVAILABLE（原有分档不变）', async () => {
    for (const [status, code] of [[403, 'FORBIDDEN'], [400, 'INVALID'], [503, 'UNAVAILABLE']] as const) {
      authedMock.mockResolvedValue(resp(status, { code: 'X' }));
      expect((await publish()).code, `${status} 分档变了`).toBe(code);
    }
  });

  it('★ 请求本身抛异常（断网）：NETWORK —— 不冒充服务端答复', async () => {
    authedMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const r = await publish();
    expect(r.code).toBe('NETWORK');
  });
});
