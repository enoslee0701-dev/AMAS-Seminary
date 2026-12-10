import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 公屏 / 回应 / 提问（V-06）。设计文档 §6.6、§6.8。
 *
 *   useRoomLive：进房拿全量；live 事件直接加 / 删公屏，同一条不重复；提问有变化回去重拿；
 *                「近 1 分钟 N 人回应」只会少算不会多算；我被禁言立即生效。
 *   ChatPanel：名字（服务器给的 → 在线名单 → 弟兄姊妹；自己是「我」）；被禁言不显示输入框；
 *              只有自己的和主持能点开操作；主持可本场禁言。
 *   QuestionsPanel：匿名的写「匿名」、没有「请上麦」；自己的问题不能点「我也想问」。
 */

const api = vi.hoisted(() => ({
  fetchLive: vi.fn(),
  sendChat: vi.fn(),
  deleteChat: vi.fn(),
  sendReaction: vi.fn(),
  askQuestion: vi.fn(),
  upvoteQuestion: vi.fn(),
  markQuestionAnswered: vi.fn(),
  deleteQuestion: vi.fn(),
  setChatBan: vi.fn(),
}));
vi.mock('../../../services/liveService', async (orig) => ({ ...(await orig<object>()), ...api }));

import { useRoomLive, type RoomLive } from '../../../components/VoiceRoom/live/useRoomLive';
import ChatPanel from '../../../components/VoiceRoom/live/ChatPanel';
import QuestionsPanel from '../../../components/VoiceRoom/live/QuestionsPanel';
import ReactionBar from '../../../components/VoiceRoom/live/ReactionBar';
import type { ChatMessage, QuestionView, LiveRecent } from '../../../services/liveService';

const ME = 'me-uuid';
const msg = (id: string, userId: string, text: string, name: string | null = null): ChatMessage =>
  ({ id, userId, name, avatar: null, text, at: 1 });
const q = (o: Partial<QuestionView>): QuestionView => ({
  id: 'q1', text: '问题', anonymous: false, userId: 'a', name: '李姊妹', votes: 0, votedByMe: false,
  answered: false, mine: false, at: 1, ...o,
});
const recent = (o: Partial<LiveRecent> = {}): LiveRecent => ({
  chat: [], questions: [], reactions: { people: 0, byKind: {} }, me: { banned: false, isManager: false }, banned: [], serverNow: 1, ...o,
});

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
const rerender = async (el: React.ReactElement) => { await act(async () => { root!.render(el); }); await settle(); };
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.body.querySelectorAll('button')]
  .find(b => b.getAttribute('aria-label') === label || (b.textContent || '').trim() === label);
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到元素；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

beforeEach(() => { for (const f of Object.values(api)) f.mockReset(); });
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('useRoomLive', () => {
  let live: RoomLive;
  const Probe: React.FC<{ enabled?: boolean }> = ({ enabled = true }) => {
    live = useRoomLive('r1', enabled, { meId: ME, realtimeHealthy: true });
    return null;
  };

  it('没启用不请求；启用后拿全量', async () => {
    api.fetchLive.mockResolvedValue({ ok: true, value: recent({ chat: [msg('m1', 'a', '平安')] }) });
    await render(<Probe enabled={false} />);
    expect(api.fetchLive).not.toHaveBeenCalled();
    expect(live.status).toBe('off');
    await rerender(<Probe enabled />);
    expect(live.status).toBe('ready');
    expect(live.chat.map(m => m.text)).toEqual(['平安']);
  });

  it('live 事件：公屏加一条（同一条不重复）、删一条；提问变化回去重拿', async () => {
    api.fetchLive.mockResolvedValue({ ok: true, value: recent() });
    await render(<Probe />);
    const m = msg('m2', 'b', '阿们');
    await act(async () => { live.onLive({ type: 'chat', message: m }); live.onLive({ type: 'chat', message: m }); });
    expect(live.chat.map(x => x.id)).toEqual(['m2']);
    await act(async () => { live.onLive({ type: 'chat_deleted', id: 'm2' }); });
    expect(live.chat).toEqual([]);
    api.fetchLive.mockClear();
    await act(async () => { live.onLive({ type: 'questions' }); });
    await settle();
    expect(api.fetchLive).toHaveBeenCalledTimes(1);
  });

  it('自己发的：服务器回来就显示；事件流再送一遍不重复', async () => {
    api.fetchLive.mockResolvedValue({ ok: true, value: recent() });
    const mine = msg('m3', ME, '我来了');
    api.sendChat.mockResolvedValue({ ok: true, value: mine });
    await render(<Probe />);
    await act(async () => { await live.sendChat('我来了'); });
    await act(async () => { live.onLive({ type: 'chat', message: mine }); });
    expect(live.chat.map(x => x.id)).toEqual(['m3']);
  });

  it('回应：飘一下几秒后消失；近 1 分钟人数按人去重，1 分钟后归零', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
    api.fetchLive.mockResolvedValue({ ok: true, value: recent() });
    await render(<Probe />);
    await act(async () => {
      live.onLive({ type: 'react', kind: 'amen', userId: 'a', at: 1 });
      live.onLive({ type: 'react', kind: 'pray', userId: 'a', at: 2 });
      live.onLive({ type: 'react', kind: 'pray', userId: 'b', at: 3 });
    });
    expect(live.bursts.length).toBe(3);
    expect(live.reactionPeople).toBe(2);
    await act(async () => { vi.advanceTimersByTime(3_000); });
    expect(live.bursts).toEqual([]);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(live.reactionPeople).toBe(0);
  });

  it('★ 我被禁言：立即生效；别人被禁言只更新主持的名单', async () => {
    api.fetchLive.mockResolvedValue({ ok: true, value: recent() });
    await render(<Probe />);
    await act(async () => { live.onLive({ type: 'banned', userId: 'x', banned: true }); });
    expect(live.banned).toBe(false);
    expect(live.bannedList).toEqual(['x']);
    await act(async () => { live.onLive({ type: 'banned', userId: ME, banned: true }); });
    expect(live.banned).toBe(true);
  });

  it('服务器没配：如实说「需要连接服务器」，不假装发出去了', async () => {
    const actual = await vi.importActual<typeof import('../../../services/liveService')>('../../../services/liveService');
    const r = await actual.sendChat('r1', 'hi');
    expect(r).toEqual({ ok: false, code: 'NOT_CONFIGURED', message: '需要连接服务器才能发言' });
  });
});

function fakeLive(o: Partial<RoomLive> = {}): RoomLive {
  const okr = async () => ({ ok: true as const, value: true as const });
  return {
    status: 'ready', chat: [], questions: [], reactionPeople: 0, bursts: [], banned: false, bannedList: [],
    onLive: vi.fn(), refresh: vi.fn(async () => {}),
    sendChat: vi.fn(async (t: string) => ({ ok: true as const, value: msg('n', ME, t) })),
    deleteChat: vi.fn(okr), react: vi.fn(async () => ({ ok: true as const, value: { people: 1, byKind: {} } })),
    ask: vi.fn(async () => ({ ok: true as const, value: q({}) })),
    upvote: vi.fn(async () => ({ ok: true as const, value: q({}) })),
    markAnswered: vi.fn(async () => ({ ok: true as const, value: q({}) })),
    deleteQuestion: vi.fn(okr), setBan: vi.fn(okr), ...o,
  };
}

describe('公屏', () => {
  const people = new Map([['b', { name: '陈弟兄', avatar: null }]]);

  it('名字：服务器给的 → 在线名单 → 弟兄姊妹；自己写「我」；不显示编号', async () => {
    const live = fakeLive({ chat: [msg('1', 'a', '一', '李姊妹'), msg('2', 'b', '二'), msg('3', 'ghost-77', '三'), msg('4', ME, '四')] });
    await render(<ChatPanel live={live} meId={ME} isManager={false} people={people} showToast={() => {}} />);
    expect(text()).toContain('李姊妹一');
    expect(text()).toContain('陈弟兄二');
    expect(text()).toContain('弟兄姊妹三');
    expect(text()).toContain('我四');
    expect(text()).not.toContain('ghost-77');
    expect(text()).toContain('不存档');
  });

  // 第 2 期（Enos 2026-12-10）改规格：别人的发言也能点开，但听众只有「举报 / 屏蔽」，没有删除、禁言。
  it('听众：自己的那条能删；别人的点开只有举报和屏蔽，不能删、不能禁言', async () => {
    const live = fakeLive({ chat: [msg('1', 'a', '别人的'), msg('2', ME, '我的')] });
    await render(<ChatPanel live={live} meId={ME} isManager={false} people={people} showToast={() => {}} />);
    expect(btn('我：我的（点开操作）')).toBeTruthy();
    await click(btn('弟兄姊妹：别人的（点开操作）'));
    expect(btn('删除这条')).toBeFalsy();
    expect(btn('本场禁言')).toBeFalsy();
    expect(btn('屏蔽此人')).toBeTruthy();
    document.body.querySelector<HTMLButtonElement>('[aria-label="关闭"]')?.click();
    await act(async () => { root!.unmount(); });
    root = null;
    await render(<ChatPanel live={live} meId={ME} isManager={false} people={people} showToast={() => {}} />);
    await click(btn('我：我的（点开操作）'));
    expect(btn('本场禁言')).toBeFalsy();
    await click(btn('删除这条'));
    expect(live.deleteChat).toHaveBeenCalledWith('2');
  });

  it('主持：点别人的发言可以本场禁言', async () => {
    const toast = vi.fn();
    const live = fakeLive({ chat: [msg('1', 'a', '广告')] });
    await render(<ChatPanel live={live} meId={ME} isManager people={people} showToast={toast} />);
    await click(btn('弟兄姊妹：广告（点开操作）'));
    await click(btn('本场禁言'));
    expect(live.setBan).toHaveBeenCalledWith('a', true);
    expect(toast).toHaveBeenCalledWith('已禁言，本场内不能再发文字和回应');
  });

  it('发送：成功清空输入；失败如实提示服务器给的原因', async () => {
    const toast = vi.fn();
    const live = fakeLive();
    (live.sendChat as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, code: 'RATE_LIMITED', message: '发得太快了，请稍等一下' });
    await render(<ChatPanel live={live} meId={ME} isManager={false} people={people} showToast={toast} />);
    const input = document.getElementById('live-chat-input') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '主内平安');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(btn('发送'));
    expect(live.sendChat).toHaveBeenCalledWith('主内平安');
    expect(toast).toHaveBeenCalledWith('发得太快了，请稍等一下');
    expect(input.value).toBe('主内平安');
    await click(btn('发送'));
    expect(input.value).toBe('');
  });

  it('★ 被禁言：没有输入框，只有说明', async () => {
    await render(<ChatPanel live={fakeLive({ banned: true })} meId={ME} isManager={false} people={people} showToast={() => {}} />);
    expect(text()).toContain('你在本场已被主持禁言');
    expect(document.getElementById('live-chat-input')).toBeNull();
  });
});

describe('提问', () => {
  it('★ 匿名的写「匿名」，主持也没有「请提问人上麦」；实名的有', async () => {
    const live = fakeLive({ questions: [q({ id: 'q1', anonymous: true, userId: null, name: null, text: '匿名的问题' }), q({ id: 'q2', text: '实名的问题' })] });
    const invite = vi.fn();
    await render(<QuestionsPanel live={live} isManager people={new Map()} showToast={() => {}} onInvite={invite} />);
    expect(text()).toContain('匿名 · 0 人也想问');
    expect(text()).toContain('李姊妹 · 0 人也想问');
    const inviteBtns = [...document.querySelectorAll('button')].filter(b => b.textContent === '请提问人上麦');
    expect(inviteBtns.length).toBe(1);
    await click(inviteBtns[0]);
    expect(invite).toHaveBeenCalledWith('a');
  });

  it('自己的问题：没有「我也想问」，可以删；听众看不到「标为已回答」', async () => {
    const live = fakeLive({ questions: [q({ mine: true, text: '我问的' })] });
    await render(<QuestionsPanel live={live} isManager={false} people={new Map()} showToast={() => {}} />);
    expect(btn('我也想问')).toBeFalsy();
    expect(btn('标为已回答')).toBeFalsy();
    await click(btn('删除'));
    expect(live.deleteQuestion).toHaveBeenCalledWith('q1');
  });

  it('匿名提问：勾选后提交带 anonymous=true', async () => {
    const live = fakeLive();
    await render(<QuestionsPanel live={live} isManager={false} people={new Map()} showToast={() => {}} />);
    const ta = document.getElementById('live-question-input') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, '怎样分辨神的旨意？');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(document.querySelector('input[type="checkbox"]'));
    await click(btn('提交问题'));
    expect(live.ask).toHaveBeenCalledWith('怎样分辨神的旨意？', true);
  });
});

describe('回应', () => {
  it('6 个回应都有读得出来的名字；被禁言时不能点；只显示人数，不排榜', async () => {
    await render(<ReactionBar live={fakeLive({ reactionPeople: 3 })} showToast={() => {}} />);
    for (const n of ['代祷中', '阿们', '哈利路亚', '爱心', '鼓掌', '平安']) expect(btn(n), n).toBeTruthy();
    expect(text()).toContain('近 1 分钟 3 人回应');
    act(() => root!.unmount()); root = null;
    await render(<ReactionBar live={fakeLive({ banned: true })} showToast={() => {}} />);
    expect((btn('阿们') as HTMLButtonElement).disabled).toBe(true);
  });
});
