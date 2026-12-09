import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

/**
 * 语音房 2.0 · 大厅「正在进行」客户端（V-12）。服务器回什么就说什么：
 *   没配服务器 → NOT_CONFIGURED（大厅整块不显示）；连不上 → NETWORK；
 *   429 → 改太频繁；503 DIRECTORY_FULL → 大厅登记不下（房间照常可用）；400 带服务器说明；
 *   200 但不是预期形状 → SERVER（不当成「没有房间」）。
 */

const net = vi.hoisted(() => ({ fetchAuthed: vi.fn() }));
vi.mock('../../services/authService', () => ({ fetchAuthed: (...a: unknown[]) => net.fetchAuthed(...a) }));

// 与 growthSyncVisibility.test 一样：先设后端地址、resetModules，再动态载入被测模块。
const load = () => import('../../services/liveDirectoryService');

const BASE = 'https://api.example.test';
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

// 后端地址：与 growthSyncVisibility.test 同一做法，全局与 import.meta.env 两处都设。
const g = globalThis as unknown as { __TEST_VITE_API_BASE_URL?: string };
const env = () => ((import.meta as unknown as { env: Record<string, string> }).env ??= {});
const setBase = (v: string) => { g.__TEST_VITE_API_BASE_URL = v; env().VITE_API_BASE_URL = v; };
beforeEach(() => { setBase(BASE); vi.resetModules(); });
afterEach(() => { setBase(''); delete g.__TEST_VITE_API_BASE_URL; net.fetchAuthed.mockReset(); });

describe('liveDirectoryService', () => {
  it('取列表：按主题过滤走查询参数；回来的 rooms 原样交出', async () => {
    net.fetchAuthed.mockResolvedValue(reply(200, { rooms: [{ roomId: 'r1' }], serverTime: 1 }));
    const { fetchLiveRooms } = await load();
    const r = await fetchLiveRooms('prayer');
    expect(net.fetchAuthed.mock.calls[0]![0]).toBe(`${BASE}/api/rooms/live?theme=prayer`);
    expect(r).toEqual({ ok: true, value: [{ roomId: 'r1' }] });
  });

  it('200 但形状不对 → 当失败，不当成「没有房间」', async () => {
    net.fetchAuthed.mockResolvedValue(reply(200, { nope: true }));
    const { fetchLiveRooms } = await load();
    expect((await fetchLiveRooms()).ok).toBe(false);
  });

  it('上报资料：PUT 到本房；错误码各说各的', async () => {
    const { publishRoomProfile } = await load();
    const profile = { theme: 'prayer' as const, format: null, title: '晚祷', notice: null, listed: true };
    net.fetchAuthed.mockResolvedValueOnce(reply(200, { profile: {} }));
    expect(await publishRoomProfile('a b', profile)).toEqual({ ok: true, value: true });
    expect(net.fetchAuthed.mock.calls[0]![0]).toBe(`${BASE}/api/rooms/a%20b/live/profile`);
    expect(net.fetchAuthed.mock.calls[0]![1].method).toBe('PUT');
    expect(JSON.parse(net.fetchAuthed.mock.calls[0]![1].body)).toEqual(profile);

    net.fetchAuthed.mockResolvedValueOnce(reply(429, { error: 'x', code: 'RATE_LIMITED' }));
    expect(await publishRoomProfile('r', profile)).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
    net.fetchAuthed.mockResolvedValueOnce(reply(503, { error: 'DIRECTORY_FULL', message: '…' }));
    expect(await publishRoomProfile('r', profile)).toMatchObject({ ok: false, code: 'DIRECTORY_FULL' });
    net.fetchAuthed.mockResolvedValueOnce(reply(400, { error: 'BAD_REQUEST', message: '标题最多 40 个字' }));
    expect(await publishRoomProfile('r', profile)).toEqual({ ok: false, code: 'BAD_REQUEST', message: '标题最多 40 个字' });
    net.fetchAuthed.mockResolvedValueOnce(reply(403, { error: 'Room manager permission required.' }));
    expect(await publishRoomProfile('r', profile)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    net.fetchAuthed.mockRejectedValueOnce(new Error('offline'));
    expect(await publishRoomProfile('r', profile)).toMatchObject({ ok: false, code: 'NETWORK' });
  });

  it('撤下：DELETE', async () => {
    net.fetchAuthed.mockResolvedValue(reply(200, { ok: true }));
    const { unpublishRoomProfile } = await load();
    expect((await unpublishRoomProfile('r')).ok).toBe(true);
    expect(net.fetchAuthed.mock.calls[0]![1].method).toBe('DELETE');
  });

  it('没配服务器：不发请求，NOT_CONFIGURED', async () => {
    setBase('');
    vi.resetModules();
    const { fetchLiveRooms } = await load();
    expect(await fetchLiveRooms()).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    expect(net.fetchAuthed).not.toHaveBeenCalled();
  });
});
