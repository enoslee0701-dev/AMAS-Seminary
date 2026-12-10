import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房第 2 期 · 举报、屏蔽、拉黑（设计文档 §6.9；Enos 2026-12-10「按你说的定」）。
 *
 *   屏蔽    只影响我自己：本机记下（按账号分开），看不到对方的公屏发言 / 署名提问，听不到对方的声音
 *   举报    选原因 + 可写一句；可顺手屏蔽；服务器表还没建时如实说「还没开通」
 *   拉黑    只有主持；选期限；服务器拒绝时如实说
 *   公屏    别人的发言也能点开（举报 / 屏蔽）；听众点开别人的发言没有「删除」「禁言」
 */

const safety = vi.hoisted(() => ({ reportPerson: vi.fn(), banPerson: vi.fn() }));
vi.mock('../../../services/roomSafetyService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/roomSafetyService')>('../../../services/roomSafetyService');
  return { ...actual, reportPerson: (...a: unknown[]) => safety.reportPerson(...a), banPerson: (...a: unknown[]) => safety.banPerson(...a) };
});

import ChatPanel from '../../../components/VoiceRoom/live/ChatPanel';
import QuestionsPanel from '../../../components/VoiceRoom/live/QuestionsPanel';
import SeatSheet from '../../../components/VoiceRoom/stage/SeatSheet';
import type { RoomLive } from '../../../components/VoiceRoom/live/useRoomLive';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { RoomVoice } from '../../../components/VoiceRoom/useRoomVoice';
import type { ChatMessage, QuestionView } from '../../../services/liveService';
import type { StageView } from '../../../services/stageService';
import { blockPerson, isBlocked, listBlocked, unblockPerson } from '../../../services/blockList';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

const ME = 'me-uuid';
const BAD = 'bad-uuid';
const msg = (id: string, userId: string, text: string, name: string | null = null): ChatMessage => ({ id, userId, name, avatar: null, text, at: 1 });
const q = (o: Partial<QuestionView>): QuestionView => ({
  id: 'q', text: '问题', anonymous: false, userId: null, name: null, votes: 0, votedByMe: false, answered: false, mine: false, at: 1, ...o,
});
function fakeLive(o: Partial<RoomLive> = {}): RoomLive {
  const okr = async () => ({ ok: true as const, value: true as const });
  return {
    status: 'ready', chat: [], questions: [], reactionPeople: 0, bursts: [], banned: false, bannedList: [],
    onLive: vi.fn(), refresh: vi.fn(async () => {}), sendChat: vi.fn(), deleteChat: vi.fn(okr), react: vi.fn(),
    ask: vi.fn(), upvote: vi.fn(), markAnswered: vi.fn(), deleteQuestion: vi.fn(okr), setBan: vi.fn(okr), ...o,
  } as RoomLive;
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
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
const inGroup = (group: string, label: string) => [...document.querySelectorAll(`[aria-label="${group}"] button`)]
  .find(b => b.textContent === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

beforeEach(() => { localStorage.clear(); setScopedIdentity(ME); });
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  safety.reportPerson.mockReset(); safety.banPerson.mockReset();
  setScopedIdentity(null);
});

describe('屏蔽名单（只在本机）', () => {
  it('★ 按账号分开记；没登录记不下；取消就没了', () => {
    expect(blockPerson(BAD, '刷屏的人')).toBe(true);
    expect(isBlocked(BAD)).toBe(true);
    setScopedIdentity('someone-else');
    expect(isBlocked(BAD)).toBe(false);
    setScopedIdentity(null);
    expect(blockPerson(BAD, 'x')).toBe(false);
    setScopedIdentity(ME);
    expect(listBlocked().map(p => p.name)).toEqual(['刷屏的人']);
    unblockPerson(BAD);
    expect(isBlocked(BAD)).toBe(false);
  });

  it('本机存的东西坏了当没有', () => {
    localStorage.clear();
    blockPerson(BAD, 'x');
    const key = Object.keys(localStorage).find(k => k.includes('amas_voice_blocked'))!;
    localStorage.setItem(key, '{坏了');
    expect(listBlocked()).toEqual([]);
    localStorage.setItem(key, JSON.stringify([{ userId: 1 }, { userId: BAD, name: 'x', at: 1 }]));
    expect(listBlocked().map(p => p.userId)).toEqual([BAD]);
  });
});

describe('公屏', () => {
  it('★ 听众点开别人的发言：只有举报和屏蔽；屏蔽后那人的发言不显示，只写隐藏了几条；自己的不受影响', async () => {
    const toast = vi.fn();
    const live = fakeLive({ chat: [msg('1', BAD, '买药加我', '某人'), msg('2', ME, '阿们'), msg('3', BAD, '再发一次', '某人')] });
    await render(<ChatPanel roomId="r1" live={live} meId={ME} isManager={false} people={new Map()} showToast={toast} />);
    await click(btn('某人：买药加我（点开操作）'));
    expect(btn('删除这条')).toBeFalsy();
    expect(btn('本场禁言')).toBeFalsy();
    expect(btn('拉黑…')).toBeFalsy();
    expect(btn('举报…')).toBeTruthy();
    await click(btn('屏蔽此人'));
    expect(toast).toHaveBeenCalledWith('已屏蔽某人：你看不到对方的发言，也听不到对方的声音。只影响你自己。');
    expect(text()).not.toContain('买药加我');
    expect(text()).not.toContain('再发一次');
    expect(text()).toContain('阿们');
    expect(text()).toContain('已隐藏 2 条你屏蔽的人的发言');
  });

  it('★ 举报：选原因、写一句 → 交给服务器；成功说主持会看到', async () => {
    const toast = vi.fn();
    safety.reportPerson.mockResolvedValue({ ok: true, value: { created: true } });
    await render(<ChatPanel roomId="r1" live={fakeLive({ chat: [msg('1', BAD, '骂人的话', '某人')] })} meId={ME} isManager={false} people={new Map()} showToast={toast} />);
    await click(btn('某人：骂人的话（点开操作）'));
    await click(btn('举报…'));
    expect(btn('提交举报')!.disabled).toBe(true);
    await click(inGroup('举报原因', '骚扰、辱骂'));
    const ta = document.getElementById('report-detail') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, '连续骂了三条');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(btn('提交举报'));
    expect(safety.reportPerson).toHaveBeenCalledWith('r1', { targetUserId: BAD, kind: 'chat', reason: 'harassment', detail: '连续骂了三条' });
    expect(toast).toHaveBeenCalledWith('已举报，主持会看到。谢谢你');
    expect(isBlocked(BAD)).toBe(false);
  });

  it('★ App Store 1.2：举报框写着情况严重可以直接写信给学院（不只到主持手里）', async () => {
    await render(<ChatPanel roomId="r1" live={fakeLive({ chat: [msg('1', BAD, '骂人的话', '某人')] })} meId={ME} isManager={false} people={new Map()} showToast={() => {}} />);
    await click(btn('某人：骂人的话（点开操作）'));
    await click(btn('举报…'));
    expect(text()).toContain('情况严重（如危及安全，或问题出在主持本人），也可以直接写信给学院');
    const mail = [...document.querySelectorAll('a')].find(a => a.getAttribute('href')?.startsWith('mailto:'));
    expect(mail?.getAttribute('href')).toMatch(/^mailto:[^?]+@[^?]+\?subject=/);
  });

  it('★ 服务器还没开通举报：如实说；勾了「同时屏蔽」的照样在本机屏蔽', async () => {
    const toast = vi.fn();
    safety.reportPerson.mockResolvedValue({ ok: false, code: 'NOT_READY', message: '举报和拉黑还没开通（服务器的数据表还没建好）' });
    await render(<ChatPanel roomId="r1" live={fakeLive({ chat: [msg('1', BAD, '广告', '某人')] })} meId={ME} isManager={false} people={new Map()} showToast={toast} />);
    await click(btn('某人：广告（点开操作）'));
    await click(btn('举报…'));
    await click(inGroup('举报原因', '广告、刷屏'));
    const box = [...document.querySelectorAll('input[type="checkbox"]')][0] as HTMLInputElement;
    await click(box);
    await click(btn('提交举报'));
    expect(toast).toHaveBeenCalledWith('举报和拉黑还没开通（服务器的数据表还没建好）。已在你这台设备屏蔽某人');
    expect(isBlocked(BAD)).toBe(true);
  });

  it('没有房间号（没连服务器）：只能屏蔽', async () => {
    await render(<ChatPanel live={fakeLive({ chat: [msg('1', BAD, '广告', '某人')] })} meId={ME} isManager people={new Map()} showToast={() => {}} />);
    await click(btn('某人：广告（点开操作）'));
    expect(btn('举报…')).toBeFalsy();
    expect(btn('拉黑…')).toBeFalsy();
    expect(btn('屏蔽此人')).toBeTruthy();
  });
});

describe('提问', () => {
  it('我屏蔽的人署名提的问题不显示；匿名的照常显示', async () => {
    blockPerson(BAD, '某人');
    const live = fakeLive({ questions: [q({ id: 'a', userId: BAD, name: '某人', text: '署名的问题' }), q({ id: 'b', anonymous: true, text: '匿名的问题' })] });
    await render(<QuestionsPanel live={live} isManager={false} people={new Map()} showToast={() => {}} />);
    expect(text()).not.toContain('署名的问题');
    expect(text()).toContain('匿名的问题');
    expect(text()).toContain('提问（1）');
  });
});

describe('麦位 · 主持拉黑', () => {
  const view = (isManager: boolean): StageView => ({
    stage: { roomId: 'r9', revision: 3, config: { micMode: 'request', seatCount: 4, speakSeconds: null },
      seats: [{ index: 1, userId: BAD, locked: false, muted: false }], queue: [], invites: [], timer: null, serverNow: 0 },
    me: { userId: ME, isManager, seat: null, muted: true, queuePosition: null, invite: null, canPublish: false, removed: false },
  });
  const stageOf = (v: StageView): RoomStage => ({ status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}), send: vi.fn() });
  const sheet = (isManager: boolean, toast = vi.fn(), onClose = vi.fn()) => {
    const v = view(isManager);
    return <SeatSheet seat={v.stage.seats[0]!} stage={stageOf(v)} voice={{} as RoomVoice}
      people={new Map([[BAD, { name: '王某', avatar: null }]])} showToast={toast} onClose={onClose} />;
  };

  it('★ 主持选期限 → 确定拉黑 → 交给服务器；成功关掉面板', async () => {
    const toast = vi.fn(); const onClose = vi.fn();
    safety.banPerson.mockResolvedValue({ ok: true, value: { until: null } });
    await render(sheet(true, toast, onClose));
    await click(btn('拉黑…'));
    expect(btn('确定拉黑')!.disabled).toBe(true);
    await click(inGroup('拉黑多久', '一直（直到解除）'));
    await click(btn('确定拉黑'));
    expect(safety.banPerson).toHaveBeenCalledWith('r9', BAD, null);
    expect(toast).toHaveBeenCalledWith('已拉黑王某，直到你解除');
    expect(onClose).toHaveBeenCalled();
  });

  it('服务器拒绝（如对方是同工）：如实说，不关面板', async () => {
    const toast = vi.fn(); const onClose = vi.fn();
    safety.banPerson.mockResolvedValue({ ok: false, code: 'FORBIDDEN', message: '不能拉黑房主或同工' });
    await render(sheet(true, toast, onClose));
    await click(btn('拉黑…'));
    await click(inGroup('拉黑多久', '7 天'));
    await click(btn('确定拉黑'));
    expect(safety.banPerson).toHaveBeenCalledWith('r9', BAD, 7);
    expect(toast).toHaveBeenCalledWith('不能拉黑房主或同工');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('听众点别人的麦位：能举报、屏蔽，不能拉黑', async () => {
    await render(sheet(false));
    expect(btn('举报…')).toBeTruthy();
    expect(btn('屏蔽此人')).toBeTruthy();
    expect(btn('拉黑…')).toBeFalsy();
  });
});
