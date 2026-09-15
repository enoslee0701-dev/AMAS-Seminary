import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * C-003 · 服务器答了 2xx，但 body 读不出来 —— 不许说成「连不上服务器」。
 *
 * announcementsService 原来把「拿到响应之后」的异常（`res.json()` 解析失败、
 * 形状不对导致的 TypeError）和「请求根本没到」一起落进同一个 catch → `network`。
 * 界面于是说「连不上服务器」—— 可服务器明明答了；写操作（发布公告）更糟：
 * 2xx 说明**多半已经做成**，按 network 处理会让人以为没发出去而再发一遍。
 *
 * 合同（与 prayerRoomService.callResult 一致）：
 *   拿到响应后出错 → server-error + 状态码（结果不明，不说「连不上」）
 *   没拿到响应     → network
 */

const BASE = 'https://api.example.test';
const authedMock = vi.fn();
vi.mock('../../services/authService', () => ({
  fetchAuthed: (...a: unknown[]) => authedMock(...a),
}));

let fetchMock: ReturnType<typeof vi.fn>;
const unreadable = (status: number) => new Response('<html>not json</html>', { status });

beforeEach(() => {
  vi.resetModules();
  (globalThis as any).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = BASE;
  authedMock.mockReset();
  fetchMock = vi.fn();
  (globalThis as any).fetch = fetchMock;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  delete (globalThis as any).__TEST_VITE_API_BASE_URL;
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = '';
  vi.restoreAllMocks();
});

const svc = () => import('../../services/announcementsService');
const api = () => import('../../services/apiResult');

describe('C-003 · 公告服务：2xx 但 body 读不出', () => {
  it('★ listAnnouncements：200 + 非 JSON → server-error(200)，不说连不上', async () => {
    fetchMock.mockResolvedValue(unreadable(200));
    const r = await (await svc()).listAnnouncements();
    const { failed, failureMessage } = await api();
    if (!failed(r)) throw new Error('应当失败');
    expect(r).toMatchObject({ reason: 'server-error', status: 200 });
    expect(failureMessage(r.reason, '加载公告')).not.toContain('连不上');
  });

  it('★ createAnnouncement：201 + 非 JSON → server-error(201)，结果不明（不断言没发出去）', async () => {
    authedMock.mockResolvedValue(unreadable(201));
    const r = await (await svc()).createAnnouncement({ title: 't', content: 'c', type: 'Notice' });
    const { failed } = await api();
    const { didNotHappen } = await import('../../services/writeOutcome');
    if (!failed(r)) throw new Error('应当失败');
    expect(r).toMatchObject({ reason: 'server-error', status: 201 });
    expect(didNotHappen(r.reason)).toBe(false);
  });

  it('☐ 请求根本没到（fetch 抛）→ 仍然是 network', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    authedMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const s = await svc();
    expect(await s.listAnnouncements()).toMatchObject({ ok: false, reason: 'network' });
    expect(await s.createAnnouncement({ title: 't', type: 'Notice' })).toMatchObject({ ok: false, reason: 'network' });
    expect(await s.deleteAnnouncement('a1')).toMatchObject({ ok: false, reason: 'network' });
  });
});
