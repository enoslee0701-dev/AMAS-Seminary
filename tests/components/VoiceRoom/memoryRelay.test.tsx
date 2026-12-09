import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 背经接龙（V-14）。设计文档 §5.3。
 *
 *   主持选本章一段（最多 30 节）、背的人 = 此刻台上（麦位顺序，每人一节轮流）。
 *   没揭晓的节遮住（面板里和整章经文里都遮）；主持本机看得到正在背的那一节，好核对；听众看不到。
 *   只有主持能点「对，显示这一节」；可以退回上一节；结束。不在这一章时「去第 N 章」。
 */

import MemoryRelay, { memoryVerseHidden, verseTexts } from '../../../components/VoiceRoom/board/MemoryRelay';
import { memoryReciter, type Board, type BoardCommand, type MemoryBoard } from '../../../services/boardService';
import { readyFormats } from '../../../components/VoiceRoom/themes/catalog';
import type { RoomBoard } from '../../../components/VoiceRoom/board/useRoomBoard';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { StageView, StageMe } from '../../../services/stageService';
import type { StagePerson } from '../../../components/VoiceRoom/stage/StageGrid';

const PSALM23 = [
  '1 耶和华是我的牧者，我必不致缺乏。',
  '2 他使我躺卧在青草地上，领我在可安歇的水边。',
  '3 他使我的灵魂苏醒，为自己的名引导我走义路。',
  '4 我虽然行过死荫的幽谷，也不怕遭害，因为你与我同在；你的杖，你的竿，都安慰我。',
  '5 在我敌人面前，你为我摆设筵席；你用油膏了我的头，使我的福杯满溢。',
  '6 我一生一世必有恩惠慈爱随着我；我且要住在耶和华的殿中，直到永远。',
];
const CH = { book: '诗篇', chapter: 23, verseCount: 6 };

function view(me: Partial<StageMe> = {}, seated: string[] = ['me', 'a']): StageView {
  const seats = Array.from({ length: 9 }, (_, index) => ({ index, userId: (seated[index] ?? null) as string | null, locked: false, muted: true }));
  return {
    stage: { roomId: 'r', revision: 4, config: { micMode: 'queue', seatCount: 8, speakSeconds: null }, seats, queue: [], invites: [], timer: null, serverNow: 0 },
    me: { userId: 'me', isManager: true, seat: 0, muted: true, queuePosition: null, invite: null, canPublish: true, removed: false, ...me },
  };
}
const fakeStage = (v: StageView): RoomStage => ({
  status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}),
  send: vi.fn(async () => ({ ok: true as const, view: v })),
});
const sent: BoardCommand[] = [];
const fakeBoard = (board: Board | null): RoomBoard => ({
  status: 'ready', state: { roomId: 'r', revision: 1, board }, busy: false, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: BoardCommand) => { sent.push(cmd); return { ok: true as const, state: { roomId: 'r', revision: 2, board } }; }),
});
const mem = (current: number, o: Partial<MemoryBoard> = {}): MemoryBoard =>
  ({ kind: 'memory', book: '诗篇', chapter: 23, from: 1, to: 4, readers: ['me', 'a'], current, ...o });
const people = new Map<string, StagePerson>([['a', { name: '李姊妹' } as StagePerson]]);

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.body.querySelectorAll('button')].find(b => (b.textContent || '').trim() === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const choose = async (id: string, value: string) => {
  const el = document.getElementById(id) as HTMLSelectElement;
  await act(async () => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); });
};
const props = (board: RoomBoard, stage: RoomStage, o: Partial<React.ComponentProps<typeof MemoryRelay>> = {}) => ({
  board, stage, people, meId: 'me', showToast: () => {}, chapter: CH, content: PSALM23, onGoTo: () => {}, ...o,
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = ''; sent.length = 0;
});

describe('规则', () => {
  it('每人一节轮转；没揭晓的节遮住，揭晓过的和范围外的照常显示', () => {
    expect([0, 1, 2, 3].map(i => memoryReciter({ readers: ['a', 'b', 'c'] }, i))).toEqual(['a', 'b', 'c', 'a']);
    const b = mem(2, { from: 3, to: 6 });
    expect([1, 2, 3, 4, 5, 6, 7].map(n => memoryVerseHidden(b, n))).toEqual([false, false, false, false, true, true, false]);
    expect(memoryVerseHidden(null, 3)).toBe(false);
  });
  it('整章内容按节号取正文', () => {
    expect(verseTexts(PSALM23).get(4)).toMatch(/^我虽然行过死荫的幽谷/);
  });
  it('目录：背经接龙已接通（排麦）；读经室三种形式都能开', () => {
    expect(readyFormats('bible').map(f => f.label)).toEqual(['共读', '轮流读经', '背经接龙']);
    expect(readyFormats('bible')[2]!.micMode).toBe('queue');
  });
});

describe('开始', () => {
  it('★ 主持选范围（从第 2 到第 5 节），背的人 = 此刻台上按麦位顺序；看板不带经文', async () => {
    await render(<MemoryRelay {...props(fakeBoard(null), fakeStage(view()))} />);
    await click(btn('背经接龙'));
    expect(text()).toContain('我 → 李姊妹');
    await choose('memory-from', '2');
    await choose('memory-to', '5');
    await click(btn('开始（4 节）'));
    expect(sent).toEqual([{ type: 'set', board: { kind: 'memory', book: '诗篇', chapter: 23, from: 2, to: 5, readers: ['me', 'a'] } }]);
  });

  it('台上没人不能开始；听众看不到入口', async () => {
    await render(<MemoryRelay {...props(fakeBoard(null), fakeStage(view({}, [])))} />);
    await click(btn('背经接龙'));
    expect(text()).toContain('台上还没有人');
    expect(btn('开始（5 节）')!.disabled).toBe(true);
    act(() => root!.unmount()); root = null;
    await render(<MemoryRelay {...props(fakeBoard(null), fakeStage(view({ isManager: false })))} />);
    expect(text()).toBe('');
  });
});

describe('进行中', () => {
  it('★ 听众：背过的显示全文，正在背的和后面的遮住；看不到「只有主持看得到」；没有操作按钮', async () => {
    await render(<MemoryRelay {...props(fakeBoard(mem(1)), fakeStage(view({ isManager: false, userId: 'x' })))} meId="x" />);
    const items = [...document.querySelectorAll('ol li')].map(li => li.textContent);
    expect(items[0]).toContain('耶和华是我的牧者');
    expect(items[1]).toBe('2……（正在背）');
    expect(items[2]).toBe('3……');
    expect(text()).toContain('李姊妹正在背第 2 节');
    expect(text()).not.toContain('只有主持看得到');
    expect(text()).not.toContain('他使我躺卧在青草地上');
    expect(document.querySelectorAll('button').length).toBe(0);
  });

  it('★ 主持：本机看得到正在背的那一节；点「对」→ next；可以退回、结束', async () => {
    await render(<MemoryRelay {...props(fakeBoard(mem(1)), fakeStage(view()))} />);
    expect(text()).toContain('只有主持看得到');
    expect(text()).toContain('他使我躺卧在青草地上');
    await click(btn('对，显示这一节'));
    await click(btn('退回上一节'));
    await click(btn('结束背经'));
    expect(sent).toEqual([{ type: 'next' }, { type: 'prev' }, { type: 'clear' }]);
  });

  it('轮到我：醒目提示', async () => {
    await render(<MemoryRelay {...props(fakeBoard(mem(0)), fakeStage(view({ isManager: false })))} />);
    expect(text()).toContain('轮到你背第 1 节');
    expect(document.querySelector('section')!.className).toContain('ring-amber-400');
  });

  it('背完了：全部显示；主持只剩「收起」', async () => {
    await render(<MemoryRelay {...props(fakeBoard(mem(4)), fakeStage(view()))} />);
    expect(text()).toContain('这一段背完了');
    expect(text()).not.toContain('……');
    expect(btn('对，显示这一节')).toBeFalsy();
    expect(btn('收起')).toBeTruthy();
  });

  it('不在这一章：有「去第 23 章」，主持也看不到核对框（手上没有这一章的经文）', async () => {
    const go = vi.fn();
    await render(<MemoryRelay {...props(fakeBoard(mem(1)), fakeStage(view()), { chapter: { book: '约翰福音', chapter: 3, verseCount: 36 }, content: [], onGoTo: go })} />);
    expect(text()).not.toContain('只有主持看得到');
    await click(btn('去第 23 章'));
    expect(go).toHaveBeenCalledWith('诗篇', 23);
  });
});
