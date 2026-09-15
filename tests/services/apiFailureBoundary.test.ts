import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  classifyFailure, failed, failureFromResponse, failureMessage, isRetryable,
} from '../../services/apiResult';

/**
 * API 客户端错误归一化的边界 —— T-017。
 *
 * apiFailureReason.test.ts 覆盖了 401 / 403 / 5xx / 4xx 的主干分类与文案。
 * 这里补三类边界，都只在本机跑，不连任何服务器：
 *
 * ```
 * 未知错误     没有状态码 / 状态码不是有效数字 / 表里没列的 5xx；fetch 抛的不是 Error
 * 超时         fetch 因超时或中止而抛（TimeoutError / AbortError）；网关 504
 * 结构化错误   服务端 JSON body 里的 code：取得到、形状不对、根本不是 JSON、body 已被读过
 * ```
 */

const BASE = 'https://api.example.test';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('未知错误', () => {
  it.each([
    ['undefined', undefined],
    ['0（请求没发出去 / 被浏览器拦下的 opaque 响应）', 0],
    ['NaN', Number.NaN],
  ])('☐ 状态码 %s → network', (_label, status) => {
    expect(classifyFailure(status as number | undefined)).toBe('network');
  });

  it.each([505, 520, 599])('☐ 表里没列的 5xx（%i）→ server-error，可重试', (status) => {
    expect(classifyFailure(status)).toBe('server-error');
    expect(isRetryable(classifyFailure(status))).toBe(true);
  });

  it('☐ 表里没列的 4xx → rejected，不叫人重试', () => {
    for (const status of [405, 410, 413, 415, 422]) {
      expect(classifyFailure(status), String(status)).toBe('rejected');
      expect(isRetryable(classifyFailure(status))).toBe(false);
    }
  });

  it('☐ failureMessage 拿到表外的原因值也不抛，退回「连不上」那句', () => {
    expect(() => failureMessage('???' as never, '保存')).not.toThrow();
    expect(failureMessage('???' as never, '保存')).toBe(failureMessage('network', '保存'));
  });
});

describe('走真实服务函数：fetch 抛出的各种东西', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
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

  const list = async () => (await import('../../services/announcementsService')).listAnnouncements();

  it.each([
    ['TimeoutError（AbortSignal.timeout 到点）', () => new DOMException('The operation timed out.', 'TimeoutError')],
    ['AbortError（请求被中止）', () => new DOMException('The user aborted a request.', 'AbortError')],
    ['TypeError: Failed to fetch', () => new TypeError('Failed to fetch')],
    ['抛的不是 Error：字符串', () => 'boom'],
    ['抛的不是 Error：undefined', () => undefined],
  ])('★ 超时 / 未知：%s → network，不带状态码，可重试', async (_label, make) => {
    fetchMock.mockRejectedValue(make());
    const r = await list();
    // 仓库没开 strictNullChecks，`if (r.ok)` 收窄不了联合类型 —— 按 apiResult.ts 的约定用 failed()
    if (!failed(r)) throw new Error(`应当失败，实际成功：${JSON.stringify(r)}`);
    expect(r.reason).toBe('network');
    expect(r.status).toBeUndefined();
    expect(isRetryable(r.reason)).toBe(true);
    expect(failureMessage(r.reason, '加载')).toContain('连不上');
  });

  it('★ 网关超时 504 → server-error：服务器答了，不说「连不上」，但可重试', async () => {
    fetchMock.mockResolvedValue(new Response('Gateway Timeout', { status: 504 }));
    const r = await list();
    // 仓库没开 strictNullChecks，`if (r.ok)` 收窄不了联合类型 —— 按 apiResult.ts 的约定用 failed()
    if (!failed(r)) throw new Error(`应当失败，实际成功：${JSON.stringify(r)}`);
    expect(r).toMatchObject({ reason: 'server-error', status: 504 });
    expect(r.code).toBeUndefined();
    expect(isRetryable(r.reason)).toBe(true);
    expect(failureMessage(r.reason, '加载')).not.toContain('连不上');
  });

  it('☐ 没配后端地址时根本不发请求 → not-configured', async () => {
    delete (globalThis as any).__TEST_VITE_API_BASE_URL;
    ((import.meta as any).env ??= {}).VITE_API_BASE_URL = '';
    const r = await list();
    expect(r).toMatchObject({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('结构化错误：failureFromResponse 读服务端自报的 code', () => {
  it('★ 顶层 code 是字符串 → 带上，分类仍按状态码', async () => {
    const f = await failureFromResponse(json(501, { code: 'CATALOG_MUTATION_UNSUPPORTED', error: 'x' }));
    expect(f).toEqual({ ok: false, reason: 'not-supported', status: 501, code: 'CATALOG_MUTATION_UNSUPPORTED' });
  });

  it.each([
    ['code 是数字', { code: 503 }],
    ['code 是对象', { code: { value: 'X' } }],
    ['code 是 null', { code: null }],
    ['code 嵌在 error 里（只认顶层）', { error: { code: 'NESTED' } }],
    ['body 是数组', [{ code: 'X' }]],
    ['body 是 JSON null', null],
    ['body 是 JSON 字符串', 'STAGING_NOT_CONFIGURED'],
  ])('★ %s → 不带 code，分类不受影响', async (_label, body) => {
    const f = await failureFromResponse(json(503, body));
    expect(f).toEqual({ ok: false, reason: 'unavailable', status: 503, code: undefined });
  });

  it.each([
    ['纯文本', 'Staging database not configured.'],
    ['空 body', ''],
    ['截断的 JSON', '{"code":"UNFINI'],
    ['HTML 错误页', '<html><body>502 Bad Gateway</body></html>'],
  ])('★ 不是 JSON（%s）→ 不抛，不带 code', async (_label, text) => {
    const f = await failureFromResponse(new Response(text, { status: 502 }));
    expect(f).toEqual({ ok: false, reason: 'server-error', status: 502, code: undefined });
  });

  it('☐ 读 code 用的是副本：调用方之后照样能读原始 body', async () => {
    const res = json(409, { code: 'DUPLICATE', message: 'already exists' });
    const f = await failureFromResponse(res);
    expect(f.code).toBe('DUPLICATE');
    await expect(res.json()).resolves.toEqual({ code: 'DUPLICATE', message: 'already exists' });
  });

  it('☐ body 已经被读过（clone 会抛）→ 不抛，仍按状态码分类', async () => {
    const res = json(403, { code: 'FORBIDDEN' });
    await res.text();
    const f = await failureFromResponse(res);
    expect(f).toEqual({ ok: false, reason: 'forbidden', status: 403, code: undefined });
  });
});
