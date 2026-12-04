import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 口袋神学：**课学到一半，父组件状态一变，就退回第 1 步**。
 *
 * ```
 * 现象   「想一想」里写了反思再点「下一步」→ 4/5 变 1/5，反思进了日志，课程进度仍是 0；
 *        第 2 步点收藏 → 2/5 变 1/5。每一节写好的课都有「想一想」，
 *        认真写反思的学员一关也完不成。
 * 原因   LessonView 等子页面定义在 PocketTheologyView 函数体里，父组件每次 setState
 *        都造出一个新的组件类型，React 把整个子页面卸载重装，内部 state 全部归零。
 * ```
 *
 * 札记、词汇表、首页弹层是同一个毛病，所以最后一条测的是这类问题本身，不只课程页。
 */

vi.mock('../../../services/ptSyncService', () => ({
  isPtSyncAvailable: () => false,
  fetchServerPtState: async () => null,
  mergePtState: (local: unknown) => local,
  schedulePtStatePush: () => {},
  ptSyncIdentity: () => 'userA',
}));

import PocketTheologyView from '../../../components/PocketTheology/PocketTheologyView';
import { setScopedIdentity } from '../../../services/scopedLocalStore';
import { STORAGE_KEY } from '../../../components/PocketTheology/helpers';

let host: HTMLDivElement;
let root: Root;

const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const buttons = () => [...host.querySelectorAll('button')];
const btn = (re: RegExp) => buttons().find(b => re.test((b.textContent || '').trim()) && !b.disabled) || null;
const byLabel = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
const click = async (el: Element | null, what: string) => {
  if (!el) throw new Error(`找不到：${what}`);
  await act(async () => { (el as HTMLElement).click(); });
  await settle();
};
/** 课程播放器右上角的「第几步 / 共几步」。 */
const counter = () => [...host.querySelectorAll('span')]
  .map(s => (s.textContent || '').trim()).find(t => /^\d+\/\d+$/.test(t)) ?? null;
const stored = () => JSON.parse(localStorage.getItem(`${STORAGE_KEY}:user:userA`) || '{}');

const type = async (value: string) => {
  const area = host.querySelector('textarea');
  if (!area) throw new Error('这一步没有输入框');
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    set.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
};

/** 往前走一步；遇到选择题就先选一项并提交。 */
const advance = async () => {
  if (btn(/^提交答案$/) === null && buttons().some(b => /^提交答案$/.test((b.textContent || '').trim()))) {
    const option = buttons().find(b => b.className.includes('border-2') && !b.disabled);
    await click(option ?? null, '选项');
  }
  if (btn(/^提交答案$/)) await click(btn(/^提交答案$/), '提交答案');
  await click(btn(/下一步|完成/), '下一步');
};

const openFirstLesson = async () => {
  await click(btn(/今日学习/), '今日学习');
  expect(counter()).toBe('1/5');
};

beforeEach(async () => {
  localStorage.clear();
  setScopedIdentity('userA');
  localStorage.setItem(`${STORAGE_KEY}:user:userA`, JSON.stringify({
    xp: 0, streak: { current: 0, longest: 0, lastDate: '' }, progress: {},
    badges: [], journal: [], dailyGoalMinutes: 3, favorites: [], onboarded: true,
  }));
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<PocketTheologyView onBack={() => {}} />); });
  await settle();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  setScopedIdentity(null);
});

describe('口袋神学：父组件状态变化不许打断正在学的课', () => {
  it('★ 写了反思再点「下一步」，进到最后一步，并能记为完成', async () => {
    await openFirstLesson();
    while (!host.querySelector('textarea')) await advance();
    const at = counter()!;
    await type('神先来找我，不是我先找到神。');
    await click(btn(/下一步/), '下一步');

    const [i, n] = at.split('/').map(Number);
    expect(counter()).toBe(`${i + 1}/${n}`);
    expect(stored().journal).toHaveLength(1);

    await click(btn(/完成/), '完成');
    expect(Object.keys(stored().progress)).toHaveLength(1);
  });

  it('★ 中途点收藏，步数不变', async () => {
    await openFirstLesson();
    await advance();
    expect(counter()).toBe('2/5');
    await click(byLabel('收藏此关'), '收藏');
    expect(counter()).toBe('2/5');
    expect(byLabel('取消收藏')).not.toBeNull();
    expect(stored().favorites).toHaveLength(1);
  });

  it('★ 子页面的 DOM 节点在父组件状态变化后仍是同一个（不是卸载重装）', async () => {
    await openFirstLesson();
    const before = host.querySelector('.z-\\[80\\]');
    await click(byLabel('收藏此关'), '收藏');
    expect(host.querySelector('.z-\\[80\\]')).toBe(before);
  });
});
