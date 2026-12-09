import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 台上界面（V-05）。设计文档 §6.3、§6.4。
 *
 *   每种身份看到的按钮不同；没有主持同意就不会出现「上麦」；
 *   闭麦 / 下麦先关本机麦克风再告诉服务器；主持没有「替别人开麦」的按钮；
 *   名字只从在线名单取，台上的人不在名单里写「弟兄姊妹」；语音没开通不画麦克风图标。
 */

import StageControls from '../../../components/VoiceRoom/stage/StageControls';
import StageGrid from '../../../components/VoiceRoom/stage/StageGrid';
import HostStageSheet from '../../../components/VoiceRoom/stage/HostStageSheet';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { RoomVoice } from '../../../components/VoiceRoom/useRoomVoice';
import type { StageView, StageMe, StageSnapshot } from '../../../services/stageService';

const ME = 'me-uuid';
const seats = (n = 4) => Array.from({ length: n + 1 }, (_, index) => ({ index, userId: null as string | null, locked: false, muted: true }));

function view(me: Partial<StageMe> = {}, stage: Partial<StageSnapshot> = {}): StageView {
  return {
    stage: {
      roomId: 'r1', revision: 3, config: { micMode: 'request', seatCount: 4, speakSeconds: null },
      seats: seats(), queue: [], invites: [], timer: null, serverNow: Date.now(), ...stage,
    },
    me: {
      userId: ME, isManager: false, seat: null, muted: true, queuePosition: null, invite: null,
      canPublish: false, removed: false, ...me,
    },
  };
}

const calls: string[] = [];
function fakeStage(v: StageView): RoomStage {
  return {
    status: 'ready', view: v, busy: false, skewMs: 0,
    refresh: vi.fn(async () => {}),
    send: vi.fn(async (cmd: { type: string }) => { calls.push(`send:${cmd.type}`); return { ok: true as const, view: v }; }),
  };
}
function fakeVoice(o: Partial<RoomVoice> = {}): RoomVoice {
  return {
    state: 'idle', available: true, peers: [], micOn: false, error: null, errorCode: null,
    diagnostics: {} as RoomVoice['diagnostics'],
    joinVoice: vi.fn(async () => { calls.push('voice:join'); }),
    leaveVoice: vi.fn(async () => {}),
    toggleMic: vi.fn(async () => {}),
    setMic: vi.fn(async (on: boolean) => { calls.push(`voice:mic:${on}`); }),
    clearError: vi.fn(), ...o,
  };
}

let host: HTMLDivElement;
let root: Root;
const toast = vi.fn();
const settle = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(el); });
  await settle();
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.body.querySelectorAll('button')]
  .find(b => b.getAttribute('aria-label') === label || (b.textContent || '').trim() === label
    || (b.textContent || '').includes(label));
const click = async (label: string) => {
  const b = btn(label);
  if (!b) throw new Error(`找不到按钮：${label}；页面：${text()}`);
  await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

beforeEach(() => { calls.length = 0; toast.mockReset(); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('底栏随身份变化', () => {
  it('听众（申请麦）：只有「举手发言」，没有上麦 / 开麦', async () => {
    const s = fakeStage(view());
    await render(<StageControls stage={s} voice={fakeVoice()} showToast={toast} onOpenManage={() => {}} />);
    expect(btn('举手发言')).toBeTruthy();
    expect(btn('上麦')).toBeFalsy();
    expect(text()).not.toContain('麦克风已');
    await click('举手发言');
    expect(calls).toEqual(['send:raise_hand']);
  });

  it('已举手：显示排第几位，可以取消', async () => {
    const s = fakeStage(view({ queuePosition: 2 }));
    await render(<StageControls stage={s} voice={fakeVoice()} showToast={toast} onOpenManage={() => {}} />);
    expect(text()).toContain('已举手 · 第 2 位');
    await click('已举手');
    expect(calls).toEqual(['send:lower_hand']);
  });

  it('★ 只有收到主持邀请才出现「上麦 / 婉拒」', async () => {
    const s = fakeStage(view({ invite: { seat: 1, expiresAt: Date.now() + 30_000 } }));
    await render(<StageControls stage={s} voice={fakeVoice()} showToast={toast} onOpenManage={() => {}} />);
    expect(text()).toContain('主持邀请你上麦');
    await click('上麦');
    expect(calls).toEqual(['send:accept_invite']);
  });

  it('仅邀请模式：听众看到说明，没有举手按钮', async () => {
    const s = fakeStage(view({}, { config: { micMode: 'invite', seatCount: 4, speakSeconds: null } }));
    await render(<StageControls stage={s} voice={fakeVoice()} showToast={toast} onOpenManage={() => {}} />);
    expect(text()).toContain('现在只有主持邀请才能上麦');
    expect(btn('举手发言')).toBeFalsy();
  });

  it('台上 + 语音可用：开麦先请服务器同意，再连语音、再开本机麦克风', async () => {
    const s = fakeStage(view({ seat: 1, canPublish: true, muted: true }));
    await render(<StageControls stage={s} voice={fakeVoice()} showToast={toast} onOpenManage={() => {}} />);
    await click('麦克风已关闭');
    expect(calls).toEqual(['send:set_muted', 'voice:join', 'voice:mic:true']);
  });

  it('★ 闭麦与下麦：先关本机麦克风，再告诉服务器（隐私优先）', async () => {
    const s = fakeStage(view({ seat: 1, canPublish: true, muted: false }));
    const v = fakeVoice({ state: 'connected', micOn: true });
    await render(<StageControls stage={s} voice={v} showToast={toast} onOpenManage={() => {}} />);
    await click('麦克风已打开');
    expect(calls).toEqual(['voice:mic:false', 'send:set_muted']);
    calls.length = 0;
    await click('下麦');
    expect(calls).toEqual(['voice:mic:false', 'send:leave_seat']);
  });

  it('台上 + 语音没开通：如实说明，不显示麦克风按钮', async () => {
    const s = fakeStage(view({ seat: 1, canPublish: true }));
    await render(<StageControls stage={s} voice={fakeVoice({ available: false })} showToast={toast} onOpenManage={() => {}} />);
    expect(text()).toContain('语音暂未开通');
    expect(text()).not.toContain('麦克风已');
    expect(btn('加入语音')).toBeFalsy();
  });

  it('被移出本场：只剩一句说明', async () => {
    const s = fakeStage(view({ removed: true }));
    await render(<StageControls stage={s} voice={fakeVoice()} showToast={toast} onOpenManage={() => {}} />);
    expect(text()).toContain('你已被主持移出本场聚会');
    expect(document.body.querySelectorAll('button').length).toBe(0);
  });

  it('主持：有「管理」，排队人数显示在上面', async () => {
    const open = vi.fn();
    const s = fakeStage(view({ isManager: true }, { queue: ['a', 'b'] }));
    await render(<StageControls stage={s} voice={fakeVoice()} showToast={toast} onOpenManage={open} />);
    expect(btn('上主持位')).toBeTruthy();
    await click('管理台上');
    expect(open).toHaveBeenCalled();
  });

  it('命令失败：如实提示服务器给的原因', async () => {
    const s = fakeStage(view());
    (s.send as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, code: 'HANDS_CLOSED', message: '现在是仅邀请模式，暂不能举手' });
    await render(<StageControls stage={s} voice={fakeVoice()} showToast={toast} onOpenManage={() => {}} />);
    await click('举手发言');
    expect(toast).toHaveBeenCalledWith('现在是仅邀请模式，暂不能举手');
  });
});

describe('麦位网格', () => {
  it('名字只从在线名单取；不在名单里的写「弟兄姊妹」，不显示编号', async () => {
    const st = seats();
    st[0]!.userId = 'host-1';
    st[1]!.userId = 'ghost-9';
    st[2]!.userId = ME;
    const people = new Map([['host-1', { name: '王弟兄', avatar: null }]]);
    await render(<StageGrid view={view({ seat: 2 }, { seats: st })} people={people} speaking={new Set()} voiceAvailable skewMs={0} onSeat={() => {}} />);
    expect(text()).toContain('王弟兄');
    expect(text()).toContain('弟兄姊妹');
    expect(text()).toContain('我');
    expect(text()).not.toContain('ghost-9');
  });

  it('语音没开通时不标「已闭麦」；开通时标出来；说话光环只跟着语音检测', async () => {
    const st = seats();
    st[1]!.userId = 'a';
    const people = new Map([['a', { name: '李姊妹', avatar: null }]]);
    await render(<StageGrid view={view({}, { seats: st })} people={people} speaking={new Set()} voiceAvailable={false} skewMs={0} onSeat={() => {}} />);
    expect(document.querySelector('[aria-label*="已闭麦"]')).toBeNull();
    act(() => root.unmount());
    await render(<StageGrid view={view({}, { seats: st })} people={people} speaking={new Set(['a'])} voiceAvailable skewMs={0} onSeat={() => {}} />);
    expect(document.querySelector('[aria-label*="已闭麦"]')).not.toBeNull();
    expect(document.querySelector('.ring-emerald-400')).not.toBeNull();
  });

  it('共同计时：显示名称与剩余时间', async () => {
    const now = Date.now();
    const v = view({}, { timer: { label: '安静', startedAt: now, durationSec: 180, userId: null }, serverNow: now });
    await render(<StageGrid view={v} people={new Map()} speaking={new Set()} voiceAvailable skewMs={0} onSeat={() => {}} />);
    const timer = document.querySelector('[role="timer"]');
    expect(timer?.textContent).toMatch(/安静.*0[23]:\d\d/);
  });
});

describe('主持管理面板', () => {
  it('★ 没有任何「替别人开麦」的按钮；同意举手发 approve', async () => {
    const st = seats();
    st[1]!.userId = 'a';
    const s = fakeStage(view({ isManager: true }, { seats: st, queue: ['b'] }));
    const people = new Map([['a', { name: '甲', avatar: null }], ['b', { name: '乙', avatar: null }], ['c', { name: '丙', avatar: null }]]);
    await render(<HostStageSheet stage={s} people={people} online={[ME, 'a', 'b', 'c']} showToast={toast} onClose={() => {}} />);
    expect(text()).not.toMatch(/开麦|打开麦克风/);
    expect(text()).toContain('丙');                  // 台下在线、没举手的人可被邀请
    await click('同意');
    expect(calls).toEqual(['send:approve']);
  });
});
