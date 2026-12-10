import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房第 2 期 · 预约（设计文档 §9）。
 *
 *   主持「预约下一场」：填名称、日期、时间、要不要在大厅显示 → 排上；已排的可取消、可加到日历
 *     · 名称空 / 时间已过 → 先在本机拦下并说原因，不发请求
 *     · 宣教分享：不给「在大厅显示」，送出去的一定是不显示
 *     · 服务器表还没建：如实说「预约还没开通」
 *   大厅「即将开始」：没开通 / 没有预约 → 整块不显示；开始前 15 分钟起才有「进入」，之前是「加到日历」
 */

const svc = vi.hoisted(() => ({ fetchRoomSchedules: vi.fn(), createSchedule: vi.fn(), cancelSchedule: vi.fn(), fetchUpcoming: vi.fn() }));
vi.mock('../../../services/scheduleService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/scheduleService')>('../../../services/scheduleService');
  return {
    ...actual,
    fetchRoomSchedules: (...a: unknown[]) => svc.fetchRoomSchedules(...a),
    createSchedule: (...a: unknown[]) => svc.createSchedule(...a),
    cancelSchedule: (...a: unknown[]) => svc.cancelSchedule(...a),
    fetchUpcoming: (...a: unknown[]) => svc.fetchUpcoming(...a),
  };
});
const ics = vi.hoisted(() => ({ saveIcs: vi.fn() }));
vi.mock('../../../services/ics', async () => {
  const actual = await vi.importActual<typeof import('../../../services/ics')>('../../../services/ics');
  return { ...actual, saveIcs: (...a: unknown[]) => ics.saveIcs(...a) };
});

import ScheduleDialog, { localDateTime } from '../../../components/VoiceRoom/stage/ScheduleDialog';
import HostStageSheet from '../../../components/VoiceRoom/stage/HostStageSheet';
import UpcomingSection from '../../../components/community/UpcomingSection';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { StageView } from '../../../services/stageService';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  await settle();
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const type = async (id: string, v: string) => {
  const el = document.getElementById(id) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sched = (over: Record<string, unknown> = {}) => ({
  id: 's1', roomId: 'r1', theme: 'prayer', title: '周三晚祷', startsAt: Date.now() + 2 * 86_400_000, listed: true, createdAt: 1, ...over,
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('主持排期', () => {
  it('★ 排一场：按设备时区换算时间，带主题和「大厅显示」；排上后列出来', async () => {
    svc.fetchRoomSchedules.mockResolvedValue({ ok: true, value: [] });
    const tomorrow = ymd(new Date(Date.now() + 86_400_000));
    const at = localDateTime(tomorrow, '20:15');
    svc.createSchedule.mockResolvedValue({ ok: true, value: sched({ id: 'n1', title: '为宣教士祷告', startsAt: at }) });
    const toast = vi.fn();
    await render(<ScheduleDialog roomId="r1" theme="prayer" showToast={toast} onClose={() => {}} />);
    expect(text()).toContain('还没有排期');
    expect(btn('排上')!.disabled).toBe(true);
    await type('schedule-title', ' 为宣教士祷告 ');
    await type('schedule-date', tomorrow);
    await type('schedule-time', '20:15');
    await click(btn('排上'));
    expect(svc.createSchedule).toHaveBeenCalledWith('r1', { title: '为宣教士祷告', startsAt: at, theme: 'prayer', listed: true });
    expect(toast).toHaveBeenCalledWith('已排上：明天 20:15「为宣教士祷告」');
    expect(text()).toContain('已排的（1）');
    expect(text()).toContain('明天 20:15 · 大厅可见');
  });

  it('取消勾选「在大厅显示」→ 送出去是不显示', async () => {
    svc.fetchRoomSchedules.mockResolvedValue({ ok: true, value: [] });
    svc.createSchedule.mockResolvedValue({ ok: true, value: sched({ listed: false }) });
    await render(<ScheduleDialog roomId="r1" theme="praise" showToast={() => {}} onClose={() => {}} />);
    await type('schedule-title', '小组赞美');
    await click(document.getElementById('schedule-listed'));
    await click(btn('排上'));
    expect(svc.createSchedule.mock.calls[0]![1]).toMatchObject({ theme: 'praise', listed: false });
  });

  it('★ 时间已过 / 太远 → 本机先拦下说原因，不发请求', async () => {
    svc.fetchRoomSchedules.mockResolvedValue({ ok: true, value: [] });
    await render(<ScheduleDialog roomId="r1" theme="prayer" showToast={() => {}} onClose={() => {}} />);
    await type('schedule-title', '晚祷');
    await type('schedule-date', ymd(new Date(Date.now() - 86_400_000)));
    await click(btn('排上'));
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('时间要在现在之后、60 天以内');
    await type('schedule-date', ymd(new Date(Date.now() + 70 * 86_400_000)));
    await click(btn('排上'));
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('时间要在现在之后、60 天以内');
    expect(svc.createSchedule).not.toHaveBeenCalled();
  });

  it('服务器拒绝（过滤词）→ 说服务器的原因', async () => {
    svc.fetchRoomSchedules.mockResolvedValue({ ok: true, value: [] });
    svc.createSchedule.mockResolvedValue({ ok: false, code: 'BLOCKED_TEXT', message: '名称里有不合适的词语，请修改' });
    await render(<ScheduleDialog roomId="r1" theme="prayer" showToast={() => {}} onClose={() => {}} />);
    await type('schedule-title', '某个词');
    await click(btn('排上'));
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('名称里有不合适的词语，请修改');
  });

  it('★ 宣教分享：没有「在大厅显示」，说明原因；送出去一定不显示', async () => {
    svc.fetchRoomSchedules.mockResolvedValue({ ok: true, value: [] });
    svc.createSchedule.mockResolvedValue({ ok: true, value: sched({ theme: 'mission', listed: false }) });
    await render(<ScheduleDialog roomId="m1" theme="mission" showToast={() => {}} onClose={() => {}} />);
    expect(document.getElementById('schedule-listed')).toBeNull();
    expect(text()).toContain('宣教分享不在大厅显示');
    await type('schedule-title', '分享会');
    await click(btn('排上'));
    expect(svc.createSchedule.mock.calls[0]![1]).toMatchObject({ theme: 'mission', listed: false });
  });

  it('已排的：取消后拿掉；加到日历', async () => {
    svc.fetchRoomSchedules.mockResolvedValue({ ok: true, value: [sched()] });
    svc.cancelSchedule.mockResolvedValue({ ok: true, value: true });
    ics.saveIcs.mockResolvedValue('shared');
    const toast = vi.fn();
    await render(<ScheduleDialog roomId="r1" theme="prayer" showToast={toast} onClose={() => {}} />);
    await click(btn('把周三晚祷加到日历'));
    expect(ics.saveIcs).toHaveBeenCalledTimes(1);
    expect(ics.saveIcs.mock.calls[0]![1]).toContain('SUMMARY:周三晚祷');
    await click(btn('取消周三晚祷'));
    expect(svc.cancelSchedule).toHaveBeenCalledWith('r1', 's1');
    expect(toast).toHaveBeenCalledWith('已取消这一场');
    expect(text()).toContain('已排的（0）');
  });

  it('★ 服务器表还没建：如实说，不给填', async () => {
    svc.fetchRoomSchedules.mockResolvedValue({ ok: false, code: 'NOT_READY', message: '预约还没开通（服务器的数据表还没建好）' });
    await render(<ScheduleDialog roomId="r1" theme="prayer" showToast={() => {}} onClose={() => {}} />);
    expect(text()).toContain('预约还没开通（服务器的数据表还没建好）');
    expect(document.getElementById('schedule-title')).toBeNull();
  });

  it('「管理台上」里有「预约下一场」，点了换成排期页', async () => {
    svc.fetchRoomSchedules.mockResolvedValue({ ok: true, value: [] });
    const v: StageView = {
      stage: { roomId: 'r7', revision: 1, config: { micMode: 'request', seatCount: 4, speakSeconds: null }, seats: [], queue: [], invites: [], timer: null, serverNow: 0 },
      me: { userId: 'me', isManager: true, seat: null, muted: true, queuePosition: null, invite: null, canPublish: false, removed: false },
    };
    const stage: RoomStage = { status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}), send: vi.fn() };
    await render(<HostStageSheet stage={stage} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="bible" />);
    await click(btn('预约下一场'));
    expect(svc.fetchRoomSchedules).toHaveBeenCalledWith('r7');
    expect(document.getElementById('schedule-title')).not.toBeNull();
  });
});

describe('大厅「即将开始」', () => {
  it('★ 还没开通 / 没连服务器 / 没有预约 → 整块不显示', async () => {
    svc.fetchUpcoming.mockResolvedValue({ ok: false, code: 'NOT_READY', message: 'x' });
    await render(<UpcomingSection onJoin={() => {}} />);
    expect(text()).not.toContain('即将开始');
    act(() => root!.unmount()); root = null;
    svc.fetchUpcoming.mockResolvedValue({ ok: true, value: [] });
    await render(<UpcomingSection onJoin={() => {}} />);
    expect(text()).not.toContain('即将开始');
  });

  it('★ 列出预约；还早 → 加到日历；开始前 15 分钟内 → 进入，点了按房间进', async () => {
    const soon = sched({ id: 'a', roomId: 'r-soon', title: '马上开始的祷告', startsAt: Date.now() + 5 * 60_000 });
    const later = sched({ id: 'b', roomId: 'r-later', theme: 'praise', title: '周六赞美', startsAt: Date.now() + 3 * 86_400_000 });
    svc.fetchUpcoming.mockResolvedValue({ ok: true, value: [soon, later] });
    ics.saveIcs.mockResolvedValue('downloaded');
    const onJoin = vi.fn();
    await render(<UpcomingSection onJoin={onJoin} />);
    expect(text()).toContain('即将开始');
    expect(text()).toContain('马上开始的祷告');
    expect(btn('把马上开始的祷告加到日历')).toBeUndefined();
    await click(btn('进入马上开始的祷告'));
    expect(onJoin.mock.calls[0]![0]).toMatchObject({ id: 'r-soon', type: 'prayer', label: '马上开始的祷告', isCustom: true });
    expect(btn('进入周六赞美')).toBeUndefined();
    await click(btn('把周六赞美加到日历'));
    expect(ics.saveIcs.mock.calls[0]![1]).toContain('SUMMARY:周六赞美');
    expect(text()).toContain('已下载日历文件');
  });

  it('App 里加不了日历 → 如实说，请记下时间', async () => {
    svc.fetchUpcoming.mockResolvedValue({ ok: true, value: [sched()] });
    ics.saveIcs.mockResolvedValue('unsupported');
    await render(<UpcomingSection onJoin={() => {}} />);
    await click(btn('把周三晚祷加到日历'));
    expect(text()).toContain('这台设备不能直接加到日历，请记下时间：');
  });

  it('按主题向服务器要；加载失败如实说', async () => {
    svc.fetchUpcoming.mockResolvedValue({ ok: false, code: 'NETWORK', message: '网络不太好，没有送到' });
    await render(<UpcomingSection onJoin={() => {}} theme="praise" />);
    expect(svc.fetchUpcoming).toHaveBeenCalledWith('praise');
    expect(text()).toContain('网络不太好，没有送到。现在看不到预约。');
  });
});
