import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 网络错误归一化的离线边界 —— T-025。
 *
 * T-017（apiFailureBoundary.test.ts）走的是公告服务那条 `fetch` 直连的路径。
 * 祷告室服务走另一条：`callResult` → `fetchAuthed` → `fetch`，而且它**多做了一件事** ——
 * 2xx 之后读 body 失败不归 network，归 server-error（「很可能已经执行了」）。
 * 离线场景下这几条边界分得最细，这里逐条钉住：
 *
 * ```
 * 断网（三家浏览器各自的报错文案）   → network，无状态码，可重试
 * 超时 / 中止                        → network
 * 2xx 之后连接断了、body 读不出      → server-error + 状态码（结果不明，不说「没送出」）
 * 结构化错误（503 / 409 带 code）    → 按状态码分类并带回 code
 * 网关错误页（502 HTML）             → server-error，无 code
 * 读路径（fetchPrayerRoom）断网       → null，不抛
 * 没配后端地址                        → not-configured，一个请求都不发
 * ```
 *
 * 只替换全局 fetch，fetchAuthed 用真的（本机无令牌，不带 Authorization）。不连任何服务器。
 */

const BASE = 'https://api.example.test';
let fetchMock: ReturnType<typeof vi.fn>;

const load = async () => {
  const svc = await import('../../services/prayerRoomService');
  const api = await import('../../services/apiResult');
  return { svc, api };
};

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  (globalThis as any).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = BASE;
  fetchMock = vi.fn();
  (globalThis as any).fetch = fetchMock;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  delete (globalThis as any).__TEST_VITE_API_BASE_URL;
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = '';
  vi.restoreAllMocks();
});

const post = async () => {
  const { svc, api } = await load();
  const r = await svc.postPrayerShare('prayer_room', '求主怜悯', false, 'req-1');
  return { r, api };
};

describe('断网与超时 → network', () => {
  it.each([
    ['Chrome 断网', () => new TypeError('Failed to fetch')],
    ['Safari 断网', () => new TypeError('Load failed')],
    ['Firefox 断网', () => new TypeError('NetworkError when attempting to fetch resource.')],
    ['超时（AbortSignal.timeout）', () => new DOMException('signal timed out', 'TimeoutError')],
    ['请求被中止', () => new DOMException('The user aborted a request.', 'AbortError')],
  ])('★ %s → network，无状态码，可重试，文案说「连不上」', async (_label, make) => {
    fetchMock.mockRejectedValue(make());
    const { r, api } = await post();
    if (!api.failed(r)) throw new Error(`应当失败：${JSON.stringify(r)}`);
    expect(r.reason).toBe('network');
    expect(r.status).toBeUndefined();
    expect(api.isRetryable(r.reason)).toBe(true);
    expect(api.failureMessage(r.reason, '发布代祷')).toContain('连不上');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('2xx 之后连接断了', () => {
  it('★ body 读到一半断开 → server-error + 200，不说成「没送出」', async () => {
    fetchMock.mockResolvedValue({
      ok: true, status: 200, headers: new Headers(),
      json: () => Promise.reject(new TypeError('network error while reading body')),
      clone() { return this; },
    });
    const { r, api } = await post();
    if (!api.failed(r)) throw new Error(`应当失败：${JSON.stringify(r)}`);
    expect(r).toMatchObject({ reason: 'server-error', status: 200 });
    expect(api.failureMessage(r.reason, '发布代祷')).not.toContain('连不上');
  });
});

describe('结构化错误', () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('★ 503 带 code → unavailable + code，可重试', async () => {
    fetchMock.mockResolvedValue(json(503, { code: 'STAGING_NOT_CONFIGURED', error: 'Staging database not configured.' }));
    const { r, api } = await post();
    if (!api.failed(r)) throw new Error('应当失败');
    expect(r).toMatchObject({ reason: 'unavailable', status: 503, code: 'STAGING_NOT_CONFIGURED' });
    expect(api.isRetryable(r.reason)).toBe(true);
  });

  it('★ 409 带 code → rejected + code，不叫人重试', async () => {
    fetchMock.mockResolvedValue(json(409, { code: 'DUPLICATE_REQUEST' }));
    const { r, api } = await post();
    if (!api.failed(r)) throw new Error('应当失败');
    expect(r).toMatchObject({ reason: 'rejected', status: 409, code: 'DUPLICATE_REQUEST' });
    expect(api.isRetryable(r.reason)).toBe(false);
  });

  it('☐ 502 网关 HTML 错误页 → server-error，无 code', async () => {
    fetchMock.mockResolvedValue(new Response('<html>502 Bad Gateway</html>', { status: 502 }));
    const { r, api } = await post();
    if (!api.failed(r)) throw new Error('应当失败');
    expect(r).toMatchObject({ reason: 'server-error', status: 502 });
    expect(r.code).toBeUndefined();
  });
});

describe('读路径与未配置', () => {
  it('★ fetchPrayerRoom 断网 → null，不抛', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { svc } = await load();
    await expect(svc.fetchPrayerRoom('prayer_room')).resolves.toBeNull();
  });

  it('☐ 没配后端地址 → not-configured，一个请求都不发', async () => {
    delete (globalThis as any).__TEST_VITE_API_BASE_URL;
    ((import.meta as any).env ??= {}).VITE_API_BASE_URL = '';
    const { r } = await post();
    expect(r).toMatchObject({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
