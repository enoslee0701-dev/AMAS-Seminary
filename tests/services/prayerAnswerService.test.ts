import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

/**
 * 代祷「已蒙应允」/「归档」客户端：请求走对路径；失败时说服务器的中文原因；表还没建说「还没开通」。
 */

const net = vi.hoisted(() => ({ fetchAuthed: vi.fn() }));
vi.mock('../../services/authService', () => ({ fetchAuthed: (...a: unknown[]) => net.fetchAuthed(...a) }));

const load = () => import('../../services/prayerAnswerService');
const BASE = 'https://api.example.test';
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;
const g = globalThis as unknown as { __TEST_VITE_API_BASE_URL?: string };
const env = () => ((import.meta as unknown as { env: Record<string, string> }).env ??= {});
const setBase = (v: string) => { g.__TEST_VITE_API_BASE_URL = v; env().VITE_API_BASE_URL = v; };
beforeEach(() => { setBase(BASE); vi.resetModules(); });
afterEach(() => { setBase(''); delete g.__TEST_VITE_API_BASE_URL; net.fetchAuthed.mockReset(); });

describe('prayerAnswerService', () => {
  it('★ 标已蒙应允 POST（带感恩的话，空白当没写）；改回 DELETE；归档 / 取消归档', async () => {
    net.fetchAuthed.mockResolvedValue(reply(200, { ok: true }));
    const { setShareAnswered, setShareArchived } = await load();
    expect(await setShareAnswered('r 1', 's1', true, ' 谢谢 ')).toEqual({ ok: true });
    expect(net.fetchAuthed.mock.calls[0]![0]).toBe(`${BASE}/api/rooms/r%201/prayer/shares/s1/answered`);
    expect(JSON.parse(net.fetchAuthed.mock.calls[0]![1].body)).toEqual({ note: '谢谢' });
    await setShareAnswered('r1', 's1', true, '   ');
    expect(JSON.parse(net.fetchAuthed.mock.calls[1]![1].body)).toEqual({ note: null });
    await setShareAnswered('r1', 's1', false);
    expect(net.fetchAuthed.mock.calls[2]![1].method).toBe('DELETE');
    await setShareArchived('r1', 's1', true);
    expect(net.fetchAuthed.mock.calls[3]![0]).toBe(`${BASE}/api/rooms/r1/prayer/shares/s1/archive`);
    expect(net.fetchAuthed.mock.calls[3]![1].method).toBe('POST');
  });

  it('★ 失败：服务器的中文原因照说；表没建 → 还没开通；限流；连不上；没配服务器', async () => {
    const { setShareAnswered, ANSWER_NOT_READY } = await load();
    net.fetchAuthed.mockResolvedValueOnce(reply(403, { error: 'FORBIDDEN', message: '只有发代祷的人能标「已蒙应允」' }));
    expect(await setShareAnswered('r1', 's1', true)).toEqual({ ok: false, message: '只有发代祷的人能标「已蒙应允」' });
    net.fetchAuthed.mockResolvedValueOnce(reply(503, { error: 'NOT_READY', message: 'x' }));
    expect(await setShareAnswered('r1', 's1', true)).toEqual({ ok: false, message: ANSWER_NOT_READY });
    net.fetchAuthed.mockResolvedValueOnce(reply(429, {}));
    expect(await setShareAnswered('r1', 's1', true)).toEqual({ ok: false, message: '操作太频繁了，请稍后再试' });
    net.fetchAuthed.mockRejectedValueOnce(new Error('offline'));
    expect(await setShareAnswered('r1', 's1', true)).toEqual({ ok: false, message: '网络不太好，没有送到' });
    setBase('');
    vi.resetModules();
    const again = await load();
    expect(await again.setShareAnswered('r1', 's1', true)).toEqual({ ok: false, message: '需要连接服务器才能操作' });
  });
});
