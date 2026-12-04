// @vitest-environment happy-dom
/**
 * 测验按实际对错计分（方案 S0-11）。改之前每一关都写死 `score: 100`，全答错也是满分。
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/ptSyncService', () => ({
  isPtSyncAvailable: () => false, fetchServerPtState: async () => null,
  mergePtState: (l: unknown) => l, schedulePtStatePush: () => {}, ptSyncIdentity: () => 'userA',
}));

import PocketTheologyView from '../../../components/PocketTheology/PocketTheologyView';
import { LESSONS } from '../../../components/PocketTheology/constants';
import { loadState, STORAGE_KEY } from '../../../components/PocketTheology/helpers';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement; let root: Root;
const text = () => host.textContent || '';
const buttons = () => [...host.querySelectorAll('button')] as HTMLButtonElement[];
const click = async (b?: Element | null) => {
  if (!b) throw new Error(`找不到按钮；当前：${text().slice(0, 160)}`);
  await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};

/* 第一关：只有单选题需要作答的那种，走完整条真实流程。 */
const lesson = LESSONS.filter(l => l.levelId === 'L0' && l.steps).sort((a, b) => a.order - b.order)[0];
const quizzes = lesson.steps!.filter(s => s.type === 'quiz_single' || s.type === 'quiz_life') as any[];

const btn = (re: RegExp) => buttons().find(b => re.test((b.textContent || '').trim()) && !b.disabled);
const play = async (right: boolean) => {
  await click(btn(/今日学习/));
  for (const step of lesson.steps!) {
    if (step.type === 'quiz_single' || step.type === 'quiz_life') {
      const option = right ? step.options[step.correctIndex] : step.options[(step.correctIndex + 1) % step.options.length];
      await click(buttons().find(b => (b.textContent || '').trim() === option));
      await click(btn(/^提交答案$/));
    }
    await click(btn(/下一步|完成/));
  }
};

beforeEach(async () => {
  localStorage.clear();
  setScopedIdentity('userA');
  localStorage.setItem(`${STORAGE_KEY}:user:userA`, JSON.stringify({
    xp: 0, streak: { current: 0, longest: 0, lastDate: '' }, progress: {},
    badges: [], journal: [], dailyGoalMinutes: 3, favorites: [], onboarded: true,
  }));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(<PocketTheologyView onBack={() => {}} />); });
});
afterEach(() => { act(() => root.unmount()); host.remove(); setScopedIdentity(null); localStorage.clear(); });

describe('口袋神学的测验分数', () => {
  it('前提：第一关里有选择题', () => { expect(quizzes.length).toBeGreaterThan(0); });

  it('★ 全答错不是满分，完成页说清答对几题', async () => {
    await play(false);
    expect(loadState().progress[lesson.id]?.score).toBe(0);
    expect(text().replace(/\s+/g, '')).toContain(`答对0/${quizzes.length}`);
  });

  it('全答对是满分', async () => {
    await play(true);
    expect(loadState().progress[lesson.id]?.score).toBe(100);
  });
});
