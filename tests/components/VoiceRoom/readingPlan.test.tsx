import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 读经室读经计划（V-17）。设计文档 §5.3 P1。
 *
 *   听众：没有计划时什么都不显示；有计划时看到全部章、现在读哪一章、读过的淡化；
 *        每章有「去读」——只翻自己的屏幕（不强制翻页）；已经在这一章时显示「在读」。
 *   主持：排计划（选书卷、从第几章到第几章，加到计划；可以拿掉；最多 20 章）；
 *        开始第一章 / 下一章；把某章标为现在读；改计划带出原计划；清空。
 */

import ReadingPlanPanel, { chapterRange } from '../../../components/VoiceRoom/board/ReadingPlanPanel';
import type { RoomBoard } from '../../../components/VoiceRoom/board/useRoomBoard';
import type { BoardCommand, ReadingPlan } from '../../../services/boardService';

const sent: BoardCommand[] = [];
const fakeBoard = (plan: ReadingPlan | null): RoomBoard => ({
  status: 'ready', state: { roomId: 'r', revision: 1, board: null, ...(plan ? { plan } : {}) }, busy: false, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: BoardCommand) => { sent.push(cmd); return { ok: true as const, state: { roomId: 'r', revision: 2, board: null } }; }),
});
const PLAN: ReadingPlan = {
  items: [{ book: '约翰福音', chapter: 1 }, { book: '约翰福音', chapter: 2 }, { book: '约翰福音', chapter: 3 }],
  current: 1,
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
const btn = (label: string) => [...document.body.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const choose = async (el: HTMLSelectElement, value: string) => {
  await act(async () => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); });
};
const here = { book: '约翰福音', chapter: 2 };
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = ''; sent.length = 0;
});

describe('章的范围', () => {
  it('从第几章到第几章；顺序反了也行；夹在这卷的章数里；不认识的书卷 = 空', () => {
    expect(chapterRange('约翰福音', 3, 5).map(x => x.chapter)).toEqual([3, 4, 5]);
    expect(chapterRange('约翰福音', 5, 3).map(x => x.chapter)).toEqual([3, 4, 5]);
    expect(chapterRange('约翰福音', 20, 30).map(x => x.chapter)).toEqual([20, 21]);
    expect(chapterRange('不存在', 1, 3)).toEqual([]);
  });
});

describe('听众', () => {
  it('没有计划：什么都不显示', async () => {
    await render(<ReadingPlanPanel board={fakeBoard(null)} isManager={false} showToast={() => {}} here={here} onGoTo={() => {}} />);
    expect(text()).toBe('');
  });

  it('★ 有计划：看到现在读哪一章、读过的、全部；「去读」只翻自己的屏幕；已在这一章显示「在读」；不能改计划', async () => {
    const go = vi.fn();
    await render(<ReadingPlanPanel board={fakeBoard(PLAN)} isManager={false} showToast={() => {}} here={{ book: '约翰福音', chapter: 3 }} onGoTo={go} />);
    expect(text()).toContain('现在读：约翰福音 2');
    expect(text()).toContain('第 2 / 3 章');
    expect(text()).toContain('约翰福音 1（读过了）');
    expect(document.querySelector('[aria-current="true"]')!.textContent).toContain('约翰福音 2（现在读）');
    expect(btn('去读「约翰福音 3」')).toBeFalsy();
    const mine = [...document.querySelectorAll('li')].find(li => li.textContent!.includes('约翰福音 3'))!;
    expect(mine.querySelectorAll('button').length).toBe(0);
    expect(mine.textContent).toMatch(/在读$/);
    await click(btn('去读「约翰福音 2」'));
    expect(go).toHaveBeenCalledWith('约翰福音', 2);
    expect(sent).toEqual([]);
    expect(btn('改计划')).toBeFalsy();
    expect(btn('清空')).toBeFalsy();
    expect(btn('下一章')).toBeFalsy();
  });
});

describe('主持', () => {
  it('★ 排计划：选书卷、从第 1 到第 3 章加进去，再加一章，拿掉一章，保存', async () => {
    await render(<ReadingPlanPanel board={fakeBoard(null)} isManager showToast={() => {}} here={here} onGoTo={() => {}} />);
    await click(btn('排读经计划'));
    await choose(document.querySelector('[aria-label="书卷"]') as HTMLSelectElement, '诗篇');
    await choose(document.getElementById('plan-from') as HTMLSelectElement, '1');
    await choose(document.getElementById('plan-to') as HTMLSelectElement, '3');
    await click(btn('加到计划'));
    await choose(document.getElementById('plan-from') as HTMLSelectElement, '23');
    await click(btn('加到计划'));
    expect(text()).toContain('还能加 16 章');
    await click(btn('从计划里拿掉「诗篇 2」'));
    await click(btn('保存计划（3 章）'));
    expect(sent).toEqual([{ type: 'plan_set', items: [
      { book: '诗篇', chapter: 1 }, { book: '诗篇', chapter: 3 }, { book: '诗篇', chapter: 23 },
    ] }]);
  });

  it('一章都没有不能保存；超过 20 章不能再加', async () => {
    await render(<ReadingPlanPanel board={fakeBoard(null)} isManager showToast={() => {}} here={here} onGoTo={() => {}} />);
    await click(btn('排读经计划'));
    expect(btn('保存计划（0 章）')!.disabled).toBe(true);
    await choose(document.querySelector('[aria-label="书卷"]') as HTMLSelectElement, '诗篇');
    await choose(document.getElementById('plan-from') as HTMLSelectElement, '1');
    await choose(document.getElementById('plan-to') as HTMLSelectElement, '21');
    expect(btn('加到计划')!.disabled).toBe(true);
    await choose(document.getElementById('plan-to') as HTMLSelectElement, '20');
    await click(btn('加到计划'));
    expect(text()).toContain('还能加 0 章');
    await choose(document.getElementById('plan-from') as HTMLSelectElement, '23');
    expect(btn('加到计划')!.disabled).toBe(true);
  });

  it('★ 还没开始：「开始第一章」；把某章标为现在读；正在读的那章没有这个按钮', async () => {
    await render(<ReadingPlanPanel board={fakeBoard({ ...PLAN, current: -1 })} isManager showToast={() => {}} here={here} onGoTo={() => {}} />);
    expect(text()).toContain('还没开始');
    await click(btn('开始第一章'));
    await click(btn('把「约翰福音 3」标为现在读'));
    expect(sent).toEqual([{ type: 'plan_goto', index: 0 }, { type: 'plan_goto', index: 2 }]);
  });

  it('进行中：下一章；正在读的那章不能再标；最后一章没有「下一章」', async () => {
    await render(<ReadingPlanPanel board={fakeBoard(PLAN)} isManager showToast={() => {}} here={here} onGoTo={() => {}} />);
    expect(btn('把「约翰福音 2」标为现在读')).toBeFalsy();
    await click(btn('下一章'));
    expect(sent).toEqual([{ type: 'plan_goto', index: 2 }]);
    act(() => root!.unmount()); root = null;
    await render(<ReadingPlanPanel board={fakeBoard({ ...PLAN, current: 2 })} isManager showToast={() => {}} here={here} onGoTo={() => {}} />);
    expect(btn('下一章')).toBeFalsy();
  });

  it('改计划带出原来的章；清空', async () => {
    await render(<ReadingPlanPanel board={fakeBoard(PLAN)} isManager showToast={() => {}} here={here} onGoTo={() => {}} />);
    await click(btn('改计划'));
    expect(btn('保存计划（3 章）')).toBeTruthy();
    expect([...document.querySelectorAll('[aria-label="计划里的章"] li')].map(li => li.textContent)).toEqual(['1. 约翰福音 1', '2. 约翰福音 2', '3. 约翰福音 3']);
    await click(btn('清空'));
    expect(sent).toEqual([{ type: 'plan_clear' }]);
  });

  it('失败时提示服务器的话', async () => {
    const toast = vi.fn();
    const b = fakeBoard(PLAN);
    b.send = vi.fn(async () => ({ ok: false as const, code: 'FORBIDDEN' as const, message: '这一步需要主持来操作' }));
    await render(<ReadingPlanPanel board={b} isManager showToast={toast} here={here} onGoTo={() => {}} />);
    await click(btn('下一章'));
    expect(toast).toHaveBeenCalledWith('这一步需要主持来操作');
  });
});
