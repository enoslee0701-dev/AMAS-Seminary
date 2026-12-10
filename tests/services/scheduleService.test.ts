import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

/**
 * 语音房第 2 期 · 预约客户端。服务器回什么就说什么：
 *   没配服务器 → NOT_CONFIGURED；表还没建（503）→ NOT_READY「预约还没开通」；
 *   过滤词 / 时间不对 / 排太多 → 用服务器的中文；200 但形状不对 → 失败，不当成「没有预约」。
 * 时间显示按设备时区：今天 / 明天 / 后天 / 几月几日 周几。
 */

const net = vi.hoisted(() => ({ fetchAuthed: vi.fn() }));
vi.mock('../../services/authService', () => ({ fetchAuthed: (...a: unknown[]) => net.fetchAuthed(...a) }));

const load = () => import('../../services/scheduleService');

const BASE = 'https://api.example.test';
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const g = globalThis as unknown as { __TEST_VITE_API_BASE_URL?: string };
const env = () => ((import.meta as unknown as { env: Record<string, string> }).env ??= {});
const setBase = (v: string) => { g.__TEST_VITE_API_BASE_URL = v; env().VITE_API_BASE_URL = v; };
beforeEach(() => { setBase(BASE); vi.resetModules(); });
afterEach(() => { setBase(''); delete g.__TEST_VITE_API_BASE_URL; net.fetchAuthed.mockReset(); });

describe('scheduleService 网络', () => {
  it('★ 排一场：POST 到本房，带主题和是否显示；回来的预约原样交出', async () => {
    const s = { id: 'a', roomId: 'r 1', theme: 'prayer', title: '晚祷', startsAt: 5, listed: true, createdAt: 1 };
    net.fetchAuthed.mockResolvedValue(reply(200, { ok: true, schedule: s }));
    const { createSchedule } = await load();
    const r = await createSchedule('r 1', { title: '晚祷', startsAt: 5, theme: 'prayer', listed: true });
    expect(r).toEqual({ ok: true, value: s });
    expect(net.fetchAuthed.mock.calls[0]![0]).toBe(`${BASE}/api/rooms/r%201/schedules`);
    expect(net.fetchAuthed.mock.calls[0]![1].method).toBe('POST');
    expect(JSON.parse(net.fetchAuthed.mock.calls[0]![1].body)).toEqual({ title: '晚祷', startsAt: 5, theme: 'prayer', listed: true });
  });

  it('大厅按主题要；取消走 DELETE', async () => {
    net.fetchAuthed.mockResolvedValueOnce(reply(200, { schedules: [] }));
    net.fetchAuthed.mockResolvedValueOnce(reply(200, { ok: true }));
    const { fetchUpcoming, cancelSchedule } = await load();
    expect(await fetchUpcoming('praise')).toEqual({ ok: true, value: [] });
    expect(net.fetchAuthed.mock.calls[0]![0]).toBe(`${BASE}/api/schedules/upcoming?theme=praise`);
    expect(await cancelSchedule('r1', 'id1')).toEqual({ ok: true, value: true });
    expect(net.fetchAuthed.mock.calls[1]![0]).toBe(`${BASE}/api/rooms/r1/schedules/id1`);
    expect(net.fetchAuthed.mock.calls[1]![1].method).toBe('DELETE');
  });

  it('★ 表还没建 → NOT_READY，说「预约还没开通」', async () => {
    net.fetchAuthed.mockResolvedValue(reply(503, { error: 'NOT_READY', message: '预约还没开通（数据表待建）' }));
    const { fetchRoomSchedules } = await load();
    expect(await fetchRoomSchedules('r1')).toEqual({ ok: false, code: 'NOT_READY', message: '预约还没开通（服务器的数据表还没建好）' });
  });

  it('服务器的中文原因照说；200 但形状不对当失败；连不上、没配服务器各说各的', async () => {
    const { createSchedule, fetchUpcoming, SCHEDULE_ERROR_TEXT } = await load();
    const body = { title: 'x', startsAt: 1, theme: 'prayer' as const, listed: true };
    net.fetchAuthed.mockResolvedValueOnce(reply(400, { error: 'BLOCKED_TEXT', message: '名称里有不合适的词语，请修改' }));
    expect(await createSchedule('r1', body)).toMatchObject({ ok: false, code: 'BLOCKED_TEXT', message: '名称里有不合适的词语，请修改' });
    net.fetchAuthed.mockResolvedValueOnce(reply(409, {}));
    expect(await createSchedule('r1', body)).toMatchObject({ ok: false, code: 'TOO_MANY', message: SCHEDULE_ERROR_TEXT.TOO_MANY });
    net.fetchAuthed.mockResolvedValueOnce(reply(200, { nope: true }));
    expect((await fetchUpcoming()).ok).toBe(false);
    net.fetchAuthed.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchUpcoming()).toMatchObject({ ok: false, code: 'NETWORK' });
    setBase('');
    vi.resetModules();
    const again = await load();
    expect(await again.fetchUpcoming()).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
  });
});

describe('时间显示', () => {
  it('★ 今天 / 明天 / 后天 / 几月几日 周几', async () => {
    const { scheduleTimeLabel } = await load();
    const now = new Date(2026, 11, 10, 9, 0).getTime();     // 12 月 10 日 周四
    expect(scheduleTimeLabel(new Date(2026, 11, 10, 19, 30).getTime(), now)).toBe('今天 19:30');
    expect(scheduleTimeLabel(new Date(2026, 11, 11, 7, 5).getTime(), now)).toBe('明天 07:05');
    expect(scheduleTimeLabel(new Date(2026, 11, 12, 20, 0).getTime(), now)).toBe('后天 20:00');
    expect(scheduleTimeLabel(new Date(2026, 11, 13, 20, 0).getTime(), now)).toBe('12月13日 周日 20:00');
  });

  it('开始前 15 分钟起才能进；开始后 1 小时内还能进', async () => {
    const { canEnterNow } = await load();
    const at = 1_000_000_000;
    expect(canEnterNow(at, at - 16 * 60_000)).toBe(false);
    expect(canEnterNow(at, at - 15 * 60_000)).toBe(true);
    expect(canEnterNow(at, at + 59 * 60_000)).toBe(true);
    expect(canEnterNow(at, at + 61 * 60_000)).toBe(false);
  });
});
