import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readdirSync } from 'node:fs';

/** 口袋神学的 15 个子页面各自一个文件，这里保证每一页单独都能渲染出内容。 */

import { PTContext, type PTContextValue } from '../../../components/PocketTheology/ptContext';
import { defaultState, xpTierFor } from '../../../components/PocketTheology/helpers';
import { LEVELS, LESSONS, TOPICS, TRADITIONS } from '../../../components/PocketTheology/constants';

/* 用 fs 列出全部子页面：以后新增一页，会自动进这条测试。 */
const names = readdirSync('components/PocketTheology/views').filter(f => f.endsWith('View.tsx')).map(f => f.replace('.tsx', ''));

const lesson = LESSONS.find(l => l.steps)!;
const propsFor: Record<string, object> = {
  LevelDetailView: { levelId: LEVELS[0].id },
  TraditionDetailView: { traditionId: TRADITIONS[0].id },
  TopicDetailView: { topicId: TOPICS[0].id },
  LessonView: { lessonId: lesson.id },
  CompleteView: { lessonId: lesson.id, gained: { xp: 10, streakDelta: 1, newBadges: [] } },
};

const ctx = (): PTContextValue => {
  const state = { ...defaultState(), onboarded: true };
  return {
    state, setState: () => {}, setRoute: () => {}, onBack: () => {}, completeLesson: () => {},
    recommendedLesson: lesson, currentTier: xpTierFor(0), lifeTreeGuideOpen: false, setLifeTreeGuideOpen: () => {},
  };
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('口袋神学子页面', () => {
  it('一共 15 页', () => { expect(names).toHaveLength(15); });
  it.each(names)('%s 能单独渲染', async name => {
    const View: React.FC<any> = (await import(`../../../components/PocketTheology/views/${name}.tsx`)).default;
    await act(async () => { root.render(<PTContext.Provider value={ctx()}><View {...propsFor[name]} /></PTContext.Provider>); });
    expect((host.textContent ?? '').length).toBeGreaterThan(10);
  });
});
