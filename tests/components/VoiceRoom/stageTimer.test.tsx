import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 共同计时与排麦自动换人（V-07）。设计文档 §6.4 规则 6、§6.7。
 *
 *   排麦发言计时到点 → 全房看到「N 秒后换下一位」，发言人自己看到「时间到了，请做结束祷告」；
 *   最后 30 秒提醒发言人；到点只提示、不替人断麦；
 *   主持可以给台上某人计时 / 再给 1 分钟 / 停止；共同计时（安静祷告）到点轻提示一次。
 */

import TimerBadge, { timerPhase, AUTO_ADVANCE_GRACE_SEC } from '../../../components/VoiceRoom/stage/TimerBadge';
import SpeakerTimeNotice from '../../../components/VoiceRoom/stage/SpeakerTimeNotice';
import SeatSheet from '../../../components/VoiceRoom/stage/SeatSheet';
import StageSection from '../../../components/VoiceRoom/stage/StageSection';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { RoomVoice } from '../../../components/VoiceRoom/useRoomVoice';
import type { StageView, StageMe, StageSnapshot, StageTimer } from '../../../services/stageService';

const ME = 'me';
const T0 = 1_800_000_000_000;
const seats = () => Array.from({ length: 5 }, (_, index) => ({ index, userId: null as string | null, locked: false, muted: true }));
function view(me: Partial<StageMe> = {}, stage: Partial<StageSnapshot> = {}): StageView {
  return {
    stage: { roomId: 'r', revision: 1, config: { micMode: 'queue', seatCount: 4, speakSeconds: 180 }, seats: seats(), queue: [],
      invites: [], timer: null, serverNow: T0, ...stage },
    me: { userId: ME, isManager: false, seat: null, muted: true, queuePosition: null, invite: null, canPublish: false, removed: false, ...me },
  };
}
const timer = (o: Partial<StageTimer> = {}): StageTimer => ({ label: '发言', startedAt: T0, durationSec: 180, userId: 'a', ...o });
const sent: unknown[] = [];
const fakeStage = (v: StageView): RoomStage => ({
  status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: unknown) => { sent.push(cmd); return { ok: true as const, view: v }; }),
});
const voice = { state: 'idle', available: false, peers: [], micOn: false } as unknown as RoomVoice;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.body.querySelectorAll('button')].find(b => (b.textContent || '').trim() === label);
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = ''; sent.length = 0;
  vi.useRealTimers();
});

describe('timerPhase', () => {
  it('排麦 + 给某人计时：到点后算出离自动换人还有几秒；没到点为 null', () => {
    expect(timerPhase(timer(), 'queue', T0 + 170_000, 0)).toEqual({ left: 10, over: false, autoAdvanceIn: null });
    expect(timerPhase(timer(), 'queue', T0 + 185_000, 0)).toEqual({ left: -5, over: true, autoAdvanceIn: AUTO_ADVANCE_GRACE_SEC - 5 });
    expect(timerPhase(timer(), 'queue', T0 + 300_000, 0).autoAdvanceIn).toBe(0);
  });
  it('共同计时（没有对象）或不是排麦：不会自动换人', () => {
    expect(timerPhase(timer({ userId: null }), 'queue', T0 + 185_000, 0).autoAdvanceIn).toBeNull();
    expect(timerPhase(timer(), 'request', T0 + 185_000, 0).autoAdvanceIn).toBeNull();
  });
  it('用服务器时间校正本机时钟偏差', () => {
    expect(timerPhase(timer(), 'queue', T0, 10_000).left).toBe(170);
  });
});

describe('全房看到的计时', () => {
  it('排麦到点：「已到时间 · N 秒后换下一位」', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval'] });
    vi.setSystemTime(T0 + 190_000);
    await render(<TimerBadge timer={timer()} skewMs={0} micMode="queue" people={new Map([['a', { name: '李姊妹', avatar: null }]])} />);
    expect(text()).toContain('发言 · 李姊妹 已到时间 · 20 秒后换下一位');
  });
});

describe('发言人自己看到的提醒', () => {
  const onSeat = (t: StageTimer, micMode: 'queue' | 'request' = 'queue') =>
    view({ seat: 1 }, { timer: t, config: { micMode, seatCount: 4, speakSeconds: 180 } });

  it('还早：什么都不显示', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval'] });
    vi.setSystemTime(T0 + 60_000);
    await render(<SpeakerTimeNotice view={onSeat(timer({ userId: ME }))} skewMs={0} />);
    expect(text()).toBe('');
  });
  it('最后 30 秒：提醒准备结束', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval'] });
    vi.setSystemTime(T0 + 160_000);
    await render(<SpeakerTimeNotice view={onSeat(timer({ userId: ME }))} skewMs={0} />);
    expect(text()).toBe('还剩 20 秒，请准备结束');
  });
  it('★ 到点（排麦）：请做结束祷告，并说明几秒后自动请下一位', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval'] });
    vi.setSystemTime(T0 + 190_000);
    await render(<SpeakerTimeNotice view={onSeat(timer({ userId: ME }))} skewMs={0} />);
    expect(text()).toBe('时间到了，请做结束祷告；20 秒后自动请下一位');
  });
  it('到点（不是排麦）：只提示，不说自动换人', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval'] });
    vi.setSystemTime(T0 + 190_000);
    await render(<SpeakerTimeNotice view={onSeat(timer({ userId: ME }), 'request')} skewMs={0} />);
    expect(text()).toBe('时间到了，请做结束祷告');
  });
  it('计时是给别人的：我看不到这条提醒', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval'] });
    vi.setSystemTime(T0 + 190_000);
    await render(<SpeakerTimeNotice view={onSeat(timer({ userId: 'a' }))} skewMs={0} />);
    expect(text()).toBe('');
  });
});

describe('主持给台上的人计时', () => {
  it('没在计时：1 / 3 / 5 分钟；点了发 start_timer 并带上这个人', async () => {
    const st = seats();
    st[1]!.userId = 'a';
    const s = fakeStage(view({ isManager: true }, { seats: st }));
    await render(<SeatSheet seat={st[1]!} stage={s} voice={voice} people={new Map([['a', { name: '李姊妹', avatar: null }]])}
      showToast={() => {}} onClose={() => {}} />);
    expect(text()).toContain('给李姊妹计时');
    expect(btn('再给 1 分钟')).toBeFalsy();
    await act(async () => { btn('3 分钟')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(sent).toEqual([{ type: 'start_timer', label: '发言', seconds: 180, userId: 'a' }]);
  });
  it('正在给这个人计时：可以再给 1 分钟、停止计时', async () => {
    const st = seats();
    st[1]!.userId = 'a';
    const s = fakeStage(view({ isManager: true }, { seats: st, timer: timer() }));
    await render(<SeatSheet seat={st[1]!} stage={s} voice={voice} people={new Map()} showToast={() => {}} onClose={() => {}} />);
    await act(async () => { btn('再给 1 分钟')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { btn('停止计时')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(sent).toEqual([{ type: 'start_timer', label: '发言', seconds: 60, userId: 'a' }, { type: 'stop_timer' }]);
  });
  it('听众点别人的麦位：没有计时按钮', async () => {
    const st = seats();
    st[1]!.userId = 'a';
    await render(<SeatSheet seat={st[1]!} stage={fakeStage(view({}, { seats: st }))} voice={voice} people={new Map()}
      showToast={() => {}} onClose={() => {}} />);
    expect(btn('1 分钟')).toBeFalsy();
  });
});

describe('共同计时到点', () => {
  it('安静计时到点：轻轻提示一次；给某人的发言计时不在这里提示', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'setTimeout'] });
    vi.setSystemTime(T0);
    const toast = vi.fn();
    const quiet = view({}, { timer: timer({ label: '安静', durationSec: 5, userId: null }), config: { micMode: 'request', seatCount: 4, speakSeconds: null } });
    await render(<StageSection stage={fakeStage(quiet)} voice={voice} people={new Map()} online={[]} showToast={toast}
      manageOpen={false} onCloseManage={() => {}} />);
    await act(async () => { vi.advanceTimersByTime(4_000); });
    expect(toast).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1_500); });
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('安静时间到了');
    await act(async () => { vi.advanceTimersByTime(10_000); });
    expect(toast).toHaveBeenCalledTimes(1);
  });
  it('进来时已经过点：不补提示', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'setTimeout'] });
    vi.setSystemTime(T0 + 60_000);
    const toast = vi.fn();
    const quiet = view({}, { timer: timer({ label: '安静', durationSec: 5, userId: null }) });
    await render(<StageSection stage={fakeStage(quiet)} voice={voice} people={new Map()} online={[]} showToast={toast}
      manageOpen={false} onCloseManage={() => {}} />);
    await act(async () => { vi.advanceTimersByTime(10_000); });
    expect(toast).not.toHaveBeenCalled();
  });
});
