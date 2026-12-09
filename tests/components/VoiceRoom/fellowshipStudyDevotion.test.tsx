import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 团契话题卡 / 查经问题卡 / 灵修引导（V-11a）。设计文档 §5.4、§5.6、§5.7、附录 C。
 *
 *   话题卡：内置 30 张，不重复。
 *   查经：观察 → 解释 → 应用 问题卡；主持可在卡片旁加自己的按钮（安静读 2 分钟）。
 *   灵修引导：晨更 / 默想读经 / 省察祷告。开始 = 放步骤到看板 + 第一步计时；安静的步骤全员闭麦；
 *   「下一步」= 翻到下一步 + 以步骤命名的计时。听众看得到步骤，没有操作按钮；没开始时听众什么也看不到。
 *   目录：查经、灵修可以开房；宣教仍不行（等安全模式）。
 */

import DevotionGuide from '../../../components/VoiceRoom/formats/DevotionGuide';
import SlidesPanel from '../../../components/VoiceRoom/board/SlidesPanel';
import { TOPIC_CARDS, STUDY_TEMPLATE, DEVOTION_TEMPLATES, buildGuide, isSilentStep, stepLabel } from '../../../components/VoiceRoom/formats/templates';
import { creatableThemes, readyFormats } from '../../../components/VoiceRoom/themes/catalog';
import type { RoomBoard } from '../../../components/VoiceRoom/board/useRoomBoard';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { Board, BoardCommand } from '../../../services/boardService';
import type { StageView, StageMe, StageSnapshot } from '../../../services/stageService';

const T0 = 1_800_000_000_000;
const seats = () => Array.from({ length: 5 }, (_, index) => ({ index, userId: null as string | null, locked: false, muted: true }));
function view(me: Partial<StageMe> = {}, stage: Partial<StageSnapshot> = {}): StageView {
  return {
    stage: { roomId: 'r', revision: 4, config: { micMode: 'invite', seatCount: 4, speakSeconds: null }, seats: seats(), queue: [],
      invites: [], timer: null, serverNow: T0, ...stage },
    me: { userId: 'me', isManager: true, seat: null, muted: true, queuePosition: null, invite: null, canPublish: false, removed: false, ...me },
  };
}
const order: string[] = [];
const stageSent: unknown[] = [];
const boardSent: BoardCommand[] = [];
const fakeStage = (v: StageView): RoomStage => ({
  status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: { type: string }) => { stageSent.push(cmd); order.push(`stage:${cmd.type}`); return { ok: true as const, view: v }; }),
});
const fakeBoard = (board: Board | null): RoomBoard => ({
  status: 'ready', state: { roomId: 'r', revision: 1, board }, busy: false, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: BoardCommand) => { boardSent.push(cmd); order.push(`board:${cmd.type}`); return { ok: true as const, state: { roomId: 'r', revision: 2, board } }; }),
});
const guideBoard = (key: 'morning' | 'lectio' | 'examen', current: number, passage = ''): Board => {
  const t = DEVOTION_TEMPLATES.find(x => x.key === key)!;
  const g = buildGuide(t, passage);
  return { kind: 'slides', variant: 'steps', title: t.title, items: g.items, seconds: g.seconds, current };
};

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
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
};
const typeInto = async (el: HTMLTextAreaElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  order.length = 0; stageSent.length = 0; boardSent.length = 0;
});

describe('内置内容', () => {
  it('话题卡 30 张，不重复、不空', () => {
    expect(TOPIC_CARDS.length).toBe(30);
    expect(new Set(TOPIC_CARDS).size).toBe(30);
    expect(TOPIC_CARDS.every(c => c.trim().length > 0)).toBe(true);
  });

  it('查经问题卡按 观察 → 解释 → 应用 排', () => {
    const stage = STUDY_TEMPLATE.map(c => c.slice(0, 2));
    expect(stage).toEqual(['观察', '观察', '解释', '解释', '应用', '应用']);
  });

  it('安静的步骤靠名称认出（以「安静」开头）', () => {
    expect(isSilentStep('安静')).toBe(true);
    expect(isSilentStep('安静 · 感恩')).toBe(true);
    expect(isSilentStep('感恩祷告')).toBe(false);
    expect(isSilentStep('分享一个词')).toBe(false);
  });

  it('★ 经文只放进读经那几步；不填经文就原样', () => {
    const lectio = DEVOTION_TEMPLATES.find(t => t.key === 'lectio')!;
    const g = buildGuide(lectio, '  诗篇 23:1 耶和华是我的牧者  ');
    const withPassage = g.items.filter(i => i.includes('耶和华是我的牧者')).map(stepLabel);
    expect(withPassage).toEqual(['一读', '二读', '三读']);
    expect(g.seconds).toEqual(lectio.steps.map(s => s.seconds));
    const plain = buildGuide(lectio, '   ');
    expect(plain.items.every(i => i.split('\n').length === 2)).toBe(true);
    const morning = buildGuide(DEVOTION_TEMPLATES.find(t => t.key === 'morning')!, '诗篇 1');
    expect(morning.items.filter(i => i.endsWith('诗篇 1')).map(stepLabel)).toEqual(['诗篇朗读']);
  });
});

describe('灵修引导 · 开始', () => {
  it('★ 晨更：放步骤到看板（带每步秒数和经文），再开第一步的共同计时；第一步不安静，不闭麦', async () => {
    await render(<DevotionGuide board={fakeBoard(null)} stage={fakeStage(view())} showToast={() => {}} />);
    await click('开始灵修引导');
    await typeInto(document.getElementById('devotion-passage') as HTMLTextAreaElement, '诗篇 23');
    await click('开始第一步');
    const set = boardSent[0] as Extract<BoardCommand, { type: 'set' }>;
    expect(set.type).toBe('set');
    expect(set.board).toMatchObject({ kind: 'slides', variant: 'steps', title: '晨更', seconds: [180, 180, 300, 60] });
    expect((set.board as { items: string[] }).items[0]).toContain('诗篇 23');
    expect(order).toEqual(['board:set', 'stage:start_timer']);
    expect(stageSent).toEqual([{ type: 'start_timer', label: '诗篇朗读', seconds: 180 }]);
  });

  it('★ 省察祷告：第一步就是安静 —— 先全员闭麦，再计时；没有经文输入框', async () => {
    await render(<DevotionGuide board={fakeBoard(null)} stage={fakeStage(view())} showToast={() => {}} />);
    await click('开始灵修引导');
    await click('省察祷告');
    expect(document.getElementById('devotion-passage')).toBeNull();
    await click('开始第一步');
    expect(order).toEqual(['board:set', 'stage:mute_all', 'stage:start_timer']);
    expect(stageSent[1]).toEqual({ type: 'start_timer', label: '安静 · 感恩', seconds: 120 });
  });

  it('没开始时：听众什么也看不到；看板上是别的内容时主持也看不到', async () => {
    await render(<DevotionGuide board={fakeBoard(null)} stage={fakeStage(view({ isManager: false }))} showToast={() => {}} />);
    expect(text()).toBe('');
    act(() => root!.unmount()); root = null;
    const other: Board = { kind: 'slides', variant: 'topics', title: '话题', items: ['a'], seconds: [], current: 0 };
    await render(<DevotionGuide board={fakeBoard(other)} stage={fakeStage(view())} showToast={() => {}} />);
    expect(text()).toBe('');
  });
});

describe('灵修引导 · 进行中', () => {
  it('★ 下一步：翻到下一步，再开以步骤命名的计时；下一步是安静就先全员闭麦', async () => {
    await render(<DevotionGuide board={fakeBoard(guideBoard('morning', 0))} stage={fakeStage(view())} showToast={() => {}} />);
    expect(document.querySelector('[aria-current="step"]')?.textContent).toBe('诗篇朗读');
    await click('下一步');
    expect(order).toEqual(['board:goto', 'stage:mute_all', 'stage:start_timer']);
    expect(boardSent).toEqual([{ type: 'goto', index: 1 }]);
    expect(stageSent[1]).toEqual({ type: 'start_timer', label: '安静', seconds: 180 });
  });

  it('计时中：显示倒数，不再显示「开始这一步」；安静步骤提示大家闭麦', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(T0 + 30_000);
    try {
      const timer = { label: '安静', startedAt: T0, durationSec: 180, userId: null };
      await render(<DevotionGuide board={fakeBoard(guideBoard('morning', 1))} stage={fakeStage(view({}, { timer }))} showToast={() => {}} />);
      expect(document.querySelector('[role="timer"]')?.textContent).toBe('02:30');
      expect(btn('开始这一步')).toBeFalsy();
      expect(text()).toContain('这一步大家都闭麦');
    } finally { vi.useRealTimers(); }
  });

  it('别人的发言计时不算这一步的计时：仍可「开始这一步」', async () => {
    const timer = { label: '发言', startedAt: Date.now(), durationSec: 60, userId: 'a' };
    await render(<DevotionGuide board={fakeBoard(guideBoard('morning', 2))} stage={fakeStage(view({}, { timer }))} showToast={() => {}} />);
    expect(document.querySelector('[role="timer"]')).toBeNull();
    await click('开始这一步');
    expect(order).toEqual(['stage:start_timer']);
    expect(stageSent).toEqual([{ type: 'start_timer', label: '感恩祷告', seconds: 300 }]);
  });

  it('最后一步：没有「下一步」，按钮叫「结束灵修」，点了清看板', async () => {
    await render(<DevotionGuide board={fakeBoard(guideBoard('morning', 3))} stage={fakeStage(view())} showToast={() => {}} />);
    expect(btn('下一步')).toBeFalsy();
    await click('结束灵修');
    expect(boardSent).toEqual([{ type: 'clear' }]);
  });

  it('听众：看得到步骤和经文，没有任何操作按钮', async () => {
    await render(<DevotionGuide board={fakeBoard(guideBoard('lectio', 0, '约翰福音 15:5'))} stage={fakeStage(view({ isManager: false }))} showToast={() => {}} />);
    expect(text()).toContain('第 1 / 9 步');
    expect(text()).toContain('约翰福音 15:5');
    expect(document.querySelectorAll('button').length).toBe(0);
  });

  it('失败时提示，不往下走', async () => {
    const toast = vi.fn();
    const board = fakeBoard(guideBoard('morning', 0));
    board.send = vi.fn(async () => ({ ok: false as const, code: 'CONFLICT' as const, message: '内容已更新，请再试一次' }));
    await render(<DevotionGuide board={board} stage={fakeStage(view())} showToast={toast} />);
    await click('下一步');
    expect(toast).toHaveBeenCalledWith('内容已更新，请再试一次');
    expect(stageSent).toEqual([]);
  });
});

describe('查经问题卡 · 主持的附加按钮', () => {
  const study: Board = { kind: 'slides', variant: 'study', title: '归纳查经', items: STUDY_TEMPLATE, seconds: [], current: 0 };
  it('主持看到附加按钮；听众看不到', async () => {
    const extra = vi.fn();
    await render(<SlidesPanel board={fakeBoard(study)} variant="study" isManager showToast={() => {}}
      managerExtra={<button type="button" onClick={extra}>安静读 2 分钟</button>} />);
    await click('安静读 2 分钟');
    expect(extra).toHaveBeenCalled();
    act(() => root!.unmount()); root = null;
    await render(<SlidesPanel board={fakeBoard(study)} variant="study" isManager={false} showToast={() => {}}
      managerExtra={<button type="button">安静读 2 分钟</button>} />);
    expect(btn('安静读 2 分钟')).toBeFalsy();
  });
});

describe('目录', () => {
  it('团契破冰、归纳查经、三种灵修已接通；查经、灵修可以开房；宣教仍不行', () => {
    expect(readyFormats('fellowship').map(f => f.id)).toContain('fellowship.icebreak');
    expect(readyFormats('study').map(f => f.id)).toEqual(['study.inductive']);
    expect(readyFormats('devotion').map(f => f.id)).toEqual(['devotion.morning', 'devotion.lectio', 'devotion.examen']);
    expect(creatableThemes()).toEqual(expect.arrayContaining(['study', 'devotion']));
    expect(creatableThemes()).not.toContain('mission');
  });
});
