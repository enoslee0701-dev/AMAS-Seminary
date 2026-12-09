import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 讲道：提纲同步 + 问答（V-10）。设计文档 §5.5。
 *
 *   提纲：整份列出来，讲到的那一点高亮（读屏念「正在讲」）；主持点哪一点就跳到哪一点，听众不能点。
 *   主持可以把自己在本机写的大纲（一行一点）直接放上去。
 *   问答：讲道「仅邀请」时主持一键「开放举手」；不是仅邀请时不出现。
 *   目录：讲道、专题讲座、答疑时间改为已接通。
 */

import SlidesPanel, { notesToSectionsText } from '../../../components/VoiceRoom/board/SlidesPanel';
import QuestionsPanel from '../../../components/VoiceRoom/live/QuestionsPanel';
import { readyFormats } from '../../../components/VoiceRoom/themes/catalog';
import type { RoomBoard } from '../../../components/VoiceRoom/board/useRoomBoard';
import type { RoomLive } from '../../../components/VoiceRoom/live/useRoomLive';
import type { Board, BoardCommand } from '../../../services/boardService';

const sent: BoardCommand[] = [];
const fakeBoard = (board: Board | null): RoomBoard => ({
  status: 'ready', state: { roomId: 'r', revision: 1, board }, busy: false, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: BoardCommand) => { sent.push(cmd); return { ok: true as const, state: { roomId: 'r', revision: 2, board } }; }),
});
const outline = (current: number): Board => ({
  kind: 'slides', variant: 'outline', title: '登山宝训', items: ['一、虚心的人有福了', '二、哀恸的人有福了', '三、温柔的人有福了'], seconds: [], current,
});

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
const click = async (el: Element | undefined) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = ''; sent.length = 0;
});

describe('讲道提纲同步', () => {
  it('★ 听众：整份提纲列出，讲到的那一点高亮并标「正在讲」，讲过的变淡；不能点', async () => {
    await render(<SlidesPanel board={fakeBoard(outline(1))} variant="outline" isManager={false} showToast={() => {}} />);
    const items = [...document.querySelectorAll('ol li')];
    expect(items.map(li => li.textContent)).toEqual(['一、虚心的人有福了', '二、哀恸的人有福了（正在讲）', '三、温柔的人有福了']);
    expect(items[1]!.getAttribute('aria-current')).toBe('step');
    expect(items[0]!.querySelector('.opacity-60')).not.toBeNull();
    expect(document.querySelectorAll('ol button').length).toBe(0);
  });

  it('主持：点哪一点就跳到哪一点；点当前这点不发请求', async () => {
    await render(<SlidesPanel board={fakeBoard(outline(0))} variant="outline" isManager showToast={() => {}} />);
    const pts = [...document.querySelectorAll('ol button')];
    await click(pts[0]);
    await click(pts[2]);
    expect(sent).toEqual([{ type: 'goto', index: 2 }]);
  });

  it('本机大纲（一行一点）变成每点一项；已经空行分段的原样保留', () => {
    expect(notesToSectionsText('1. 引言\n2. 经文释义\n\n')).toBe('1. 引言\n\n2. 经文释义');
    expect(notesToSectionsText('一、\n要点 a\n\n二、')).toBe('一、\n要点 a\n\n二、');
  });

  it('主持放提纲：可以直接用自己在本机写的大纲', async () => {
    await render(<SlidesPanel board={fakeBoard(null)} variant="outline" isManager showToast={() => {}}
      presets={[{ title: '我在本机写的大纲', text: notesToSectionsText('1. 引言\n2. 应用') }]} />);
    await click(btn('放提纲'));
    await click(btn('我在本机写的大纲'));
    await click(btn('放上去（2 点）'));
    expect(sent).toEqual([{ type: 'set', board: { kind: 'slides', variant: 'outline', title: '我在本机写的大纲', items: ['1. 引言', '2. 应用'] } }]);
  });
});

describe('问答', () => {
  const live = { status: 'ready', questions: [], banned: false } as unknown as RoomLive;
  it('仅邀请时：主持一键「开放举手」', async () => {
    const open = vi.fn();
    await render(<QuestionsPanel live={live} isManager people={new Map()} showToast={() => {}} onOpenHands={open} />);
    await click(btn('开放举手'));
    expect(open).toHaveBeenCalled();
  });
  it('听众、或不是仅邀请：没有这个按钮', async () => {
    await render(<QuestionsPanel live={live} isManager={false} people={new Map()} showToast={() => {}} onOpenHands={() => {}} />);
    expect(btn('开放举手')).toBeFalsy();
    act(() => root!.unmount()); root = null;
    await render(<QuestionsPanel live={live} isManager people={new Map()} showToast={() => {}} />);
    expect(btn('开放举手')).toBeFalsy();
  });
});

describe('目录', () => {
  it('讲道室三种形式、课堂答疑两种形式都已接通', () => {
    expect(readyFormats('preaching').map(f => f.label)).toEqual(['讲道', '专题讲座', '见证会']);
    expect(readyFormats('classroom').map(f => f.label)).toEqual(['答疑时间', '读书会']);
  });
});
