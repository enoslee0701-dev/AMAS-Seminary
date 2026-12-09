import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 查经应用墙、灵修自定义步骤（V-15）。设计文档 §5.4 P1、§5.7 P1。
 *
 *   应用墙：查经结束时每人写一句「我的应用」，沿用分享墙（可匿名、可删、可举报），默认不匿名。
 *   自定义步骤：主持写名称、选分钟（0 = 不计时），最多 12 步；空名称的步骤丢掉；
 *              名称以「安静」开头的步骤开始时全员闭麦（与内置模板同一规则）。
 */

const svc = vi.hoisted(() => ({
  fetchPrayerRoom: vi.fn(async (..._a: unknown[]) => ({ serverTime: Date.now(), topics: [], shares: [], presence: [], isManager: false, isHost: false })),
}));
vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>('../../../services/prayerRoomService');
  return { ...actual, isPrayerBackendConfigured: () => true, fetchPrayerRoom: (...a: unknown[]) => svc.fetchPrayerRoom(...a) };
});

import FellowshipShareWall from '../../../components/VoiceRoom/FellowshipShareWall';
import DevotionGuide from '../../../components/VoiceRoom/formats/DevotionGuide';
import { buildCustomGuide, CUSTOM_STEPS_MAX } from '../../../components/VoiceRoom/formats/templates';
import type { RoomBoard } from '../../../components/VoiceRoom/board/useRoomBoard';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { Board, BoardCommand } from '../../../services/boardService';
import type { StageView } from '../../../services/stageService';

const v: StageView = {
  stage: { roomId: 'r', revision: 4, config: { micMode: 'invite', seatCount: 4, speakSeconds: null }, seats: [], queue: [], invites: [], timer: null, serverNow: 0 },
  me: { userId: 'me', isManager: true, seat: null, muted: true, queuePosition: null, invite: null, canPublish: false, removed: false },
};
const order: string[] = [];
const boardSent: BoardCommand[] = [];
const stageSent: unknown[] = [];
const stage: RoomStage = {
  status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: { type: string }) => { stageSent.push(cmd); order.push(`stage:${cmd.type}`); return { ok: true as const, view: v }; }),
};
const board = (b: Board | null): RoomBoard => ({
  status: 'ready', state: { roomId: 'r', revision: 1, board: b }, busy: false, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: BoardCommand) => { boardSent.push(cmd); order.push(`board:${cmd.type}`); return { ok: true as const, state: { roomId: 'r', revision: 2, board: b } }; }),
});

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.body.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
};
const typeInto = async (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};
const choose = async (el: HTMLSelectElement, value: string) => {
  await act(async () => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); });
};
const byLabel = <T extends Element>(label: string) => document.querySelector(`[aria-label="${label}"]`) as T;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  order.length = 0; boardSent.length = 0; stageSent.length = 0;
});

describe('查经应用墙', () => {
  it('标题「应用墙」，提示写一句这周想做的改变；默认不匿名；团契分享墙不受影响', async () => {
    await render(<FellowshipShareWall roomId="s" ready showToast={() => {}} variant="study" />);
    expect(document.querySelector('section')!.getAttribute('aria-label')).toBe('应用墙');
    expect(document.querySelector('textarea')!.getAttribute('aria-label')).toBe('我的应用');
    expect(document.querySelector('textarea')!.getAttribute('placeholder')).toContain('这一周我想做出的改变');
    expect(btn('匿名发布')!.getAttribute('aria-pressed')).toBe('false');
    expect(text()).toContain('还没有人写应用');
    expect(text()).not.toContain('不要写真实地名');
  });
});

describe('灵修自定义步骤', () => {
  it('名称去空白、空名称丢掉、分钟换成秒；一步都没有或超过 12 步不行', () => {
    expect(buildCustomGuide([{ label: '  安静  默想 ', minutes: 3 }, { label: '   ', minutes: 5 }, { label: '祷告', minutes: 0 }]))
      .toEqual({ items: ['安静 默想', '祷告'], seconds: [180, 0] });
    expect(buildCustomGuide([{ label: ' ', minutes: 1 }])).toBeNull();
    expect(buildCustomGuide(Array.from({ length: CUSTOM_STEPS_MAX + 1 }, (_, i) => ({ label: `步骤${i}`, minutes: 1 })))).toBeNull();
    expect(buildCustomGuide([{ label: '字'.repeat(30), minutes: 1 }])!.items[0]!.length).toBe(20);
  });

  it('★ 主持「自己写」：改名称、改步骤、加一步、删一步 → 放到看板，开第一步（安静开头的先全员闭麦）', async () => {
    await render(<DevotionGuide board={board(null)} stage={stage} showToast={() => {}} />);
    await click(btn('开始灵修引导'));
    await click(btn('自己写'));
    expect(document.getElementById('devotion-passage')).toBeNull();
    await typeInto(document.getElementById('devotion-title') as HTMLInputElement, '周五晚灵修');
    await typeInto(byLabel<HTMLInputElement>('第 2 步名称'), '读诗篇 23 篇');
    await choose(byLabel<HTMLSelectElement>('第 2 步几分钟'), '10');
    await click(btn('加一步'));
    await typeInto(byLabel<HTMLInputElement>('第 4 步名称'), '主祷文');
    await choose(byLabel<HTMLSelectElement>('第 4 步几分钟'), '0');
    await click(btn('删掉第 3 步'));
    await click(btn('开始第一步'));
    expect(boardSent[0]).toEqual({ type: 'set', board: { kind: 'slides', variant: 'steps', title: '周五晚灵修',
      items: ['安静', '读诗篇 23 篇', '主祷文'], seconds: [180, 600, 0] } });
    expect(order).toEqual(['board:set', 'stage:mute_all', 'stage:start_timer']);
    expect(stageSent[1]).toEqual({ type: 'start_timer', label: '安静', seconds: 180 });
  });

  it('名称全空时不能开始；只剩一步时不能再删', async () => {
    await render(<DevotionGuide board={board(null)} stage={stage} showToast={() => {}} />);
    await click(btn('开始灵修引导'));
    await click(btn('自己写'));
    await click(btn('删掉第 3 步'));
    await click(btn('删掉第 2 步'));
    expect(btn('删掉第 1 步')!.disabled).toBe(true);
    await typeInto(byLabel<HTMLInputElement>('第 1 步名称'), '   ');
    expect(btn('开始第一步')!.disabled).toBe(true);
  });

  it('切回内置模板：照旧（经文输入框回来）', async () => {
    await render(<DevotionGuide board={board(null)} stage={stage} showToast={() => {}} />);
    await click(btn('开始灵修引导'));
    await click(btn('自己写'));
    await click(btn('晨更'));
    expect(document.getElementById('devotion-passage')).not.toBeNull();
    expect(btn('晨更')!.getAttribute('aria-pressed')).toBe('true');
    expect(btn('自己写')!.getAttribute('aria-pressed')).toBe('false');
  });
});
