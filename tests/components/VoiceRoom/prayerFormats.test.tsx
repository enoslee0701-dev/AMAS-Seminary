import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 祷告：接力祷告 / 安静祷告（V-08）。设计文档 §5.1。
 *
 *   主持面板按主题列出聚会形式，点了按形式改台上设置（带 revision）；当前形式高亮。
 *   祷告室主持可「开始安静祷告 N 分钟」：先全员闭麦，再开全房共同计时；进行中可提前结束。
 *   安静祷告面板：倒数中提示各自默祷；到点后「阿们」（就是公屏回应）；只有主持能收起。
 *   其它主题房没有「安静祷告」这一栏。
 */

import HostStageSheet from '../../../components/VoiceRoom/stage/HostStageSheet';
import SilentPrayer from '../../../components/VoiceRoom/formats/SilentPrayer';
import { findFormat, matchFormat } from '../../../components/VoiceRoom/themes/catalog';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { RoomLive } from '../../../components/VoiceRoom/live/useRoomLive';
import type { StageView, StageMe, StageSnapshot } from '../../../services/stageService';

const T0 = 1_800_000_000_000;
const seats = () => Array.from({ length: 9 }, (_, index) => ({ index, userId: null as string | null, locked: false, muted: true }));
function view(me: Partial<StageMe> = {}, stage: Partial<StageSnapshot> = {}): StageView {
  return {
    stage: { roomId: 'r', revision: 4, config: { micMode: 'request', seatCount: 8, speakSeconds: null }, seats: seats(), queue: [],
      invites: [], timer: null, serverNow: T0, ...stage },
    me: { userId: 'me', isManager: true, seat: null, muted: true, queuePosition: null, invite: null, canPublish: false, removed: false, ...me },
  };
}
const sent: { cmd: unknown; opts?: unknown }[] = [];
const fakeStage = (v: StageView): RoomStage => ({
  status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: unknown, opts?: unknown) => { sent.push({ cmd, opts }); return { ok: true as const, view: v }; }),
});
const fakeLive = (o: Partial<RoomLive> = {}) => ({
  status: 'ready', banned: false, reactionPeople: 0,
  react: vi.fn(async () => ({ ok: true as const, value: { people: 1, byKind: {} } })), ...o,
}) as unknown as RoomLive;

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
const click = async (label: string) => {
  const b = btn(label);
  if (!b) throw new Error(`找不到按钮：${label}；页面：${text()}`);
  await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = ''; sent.length = 0;
  vi.useRealTimers();
});

describe('聚会形式', () => {
  it('祷告室：同心祷告会 / 接力祷告 / 安静祷告；当前设置对上哪一种就高亮哪一种', async () => {
    const s = fakeStage(view({}, { config: { micMode: 'queue', seatCount: 8, speakSeconds: 180 } }));
    await render(<HostStageSheet stage={s} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="prayer" />);
    const group = document.querySelector('[aria-label="聚会形式"]')!;
    const chips = [...group.querySelectorAll('button')];
    expect(chips.map(b => b.textContent)).toEqual(['同心祷告会', '接力祷告', '安静祷告']);
    expect(chips.map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    expect(text()).toContain('举手排队，轮到谁谁上麦');
  });

  it('点「接力祷告」：按形式改台上设置（排麦、8 个发言位、每人 3 分钟），带 revision', async () => {
    const s = fakeStage(view());
    await render(<HostStageSheet stage={s} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="prayer" />);
    await click('接力祷告');
    expect(sent).toEqual([{ cmd: { type: 'set_config', micMode: 'queue', seatCount: 8, speakSeconds: 180 }, opts: { withRevision: true } }]);
  });

  it('matchFormat：主持自己调过、对不上任何形式时为 null', () => {
    expect(matchFormat('prayer', { micMode: 'queue', seatCount: 8, speakSeconds: 180 })).toBe(findFormat('prayer.relay'));
    expect(matchFormat('prayer', { micMode: 'queue', seatCount: 5, speakSeconds: 180 })).toBeNull();
  });
});

describe('安静祷告 · 主持', () => {
  it('★ 开始 10 分钟：先全员闭麦，再开全房共同计时', async () => {
    const s = fakeStage(view());
    await render(<HostStageSheet stage={s} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="prayer" />);
    await click('开始 10 分钟');
    expect(sent.map(x => x.cmd)).toEqual([{ type: 'mute_all' }, { type: 'start_timer', label: '安静祷告', seconds: 600 }]);
  });

  it('进行中：只有「结束安静祷告」', async () => {
    const s = fakeStage(view({}, { timer: { label: '安静祷告', startedAt: T0, durationSec: 600, userId: null } }));
    await render(<HostStageSheet stage={s} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="prayer" />);
    expect(btn('开始 10 分钟')).toBeFalsy();
    await click('结束安静祷告');
    expect(sent.map(x => x.cmd)).toEqual([{ type: 'stop_timer' }]);
  });

  it('其它主题房没有「安静祷告」这一栏，但有自己的聚会形式', async () => {
    await render(<HostStageSheet stage={fakeStage(view())} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="fellowship" />);
    expect(text()).not.toContain('安静祷告');
    expect([...document.querySelector('[aria-label="聚会形式"]')!.querySelectorAll('button')].map(b => b.textContent))
      .toEqual(['圆桌交通', '破冰话题', '感恩分享']); // V-11a 起破冰话题已接通
  });
});

describe('安静祷告 · 全房看到的', () => {
  const silent = (me: Partial<StageMe> = {}) =>
    view(me, { timer: { label: '安静祷告', startedAt: T0, durationSec: 600, userId: null } });

  it('倒数中：提示各自默祷；听众没有「提前结束」', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval'] });
    vi.setSystemTime(T0 + 30_000);
    await render(<SilentPrayer stage={fakeStage(silent({ isManager: false }))} live={fakeLive()} showToast={() => {}} />);
    expect(text()).toContain('09:30');
    expect(text()).toContain('各自默祷');
    expect(btn('提前结束')).toBeFalsy();
    expect(btn('阿们')).toBeFalsy();
  });

  it('★ 到点：一起说「阿们」（公屏回应）；主持可以收起', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval'] });
    vi.setSystemTime(T0 + 601_000);
    const live = fakeLive();
    const s = fakeStage(silent());
    await render(<SilentPrayer stage={s} live={live} showToast={() => {}} />);
    expect(text()).toContain('时间到了');
    await click('阿们');
    expect(live.react).toHaveBeenCalledWith('amen');
    await click('收起');
    expect(sent.map(x => x.cmd)).toEqual([{ type: 'stop_timer' }]);
  });

  it('不是安静祷告的计时（给某人的发言计时、别的共同计时）：不显示', async () => {
    await render(<SilentPrayer stage={fakeStage(view({}, { timer: { label: '发言', startedAt: T0, durationSec: 60, userId: 'a' } }))}
      live={fakeLive()} showToast={() => {}} />);
    expect(text()).toBe('');
  });
});
