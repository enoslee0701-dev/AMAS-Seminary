import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 「我的学习进度 · 继续上次学习」这张卡，指的是不是**上次真的在学的那门**。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   卡片自己写着「继续上次学习」（components/CoursesView.tsx 那一段）；
 *        PRODUCT_OVERVIEW「主要模块 · 课程（列表、详情、收藏、进度）」
 * 入口   底部导航「课程」→ 首屏「我的学习进度」那张卡（含右上角「继续学习 ›」）
 * ```
 *
 * ## 实现现状
 *
 * ```ts
 * const inProgress = courses.find(c => c.progress > 0) || null;
 * ```
 *
 * 取的是**目录里第一门有进度的课**，跟「上次」没有任何关系。同时在学三门时，
 * 这张卡可能一直指着几个月前点过一次、停在 5% 的那门，而不是昨天学到 80% 的那门。
 *
 * 而「上次是什么时候」这台设备上是有的：`services/courseProgressStore` 的每一条
 * 都带 `updatedAt`，并且按账号分桶（`amas_course_progress:user:<id>`）。
 *
 * 合成进度数据写在合成 storage 里，不连任何服务。
 */

import CoursesView from '../../components/CoursesView';
import { TheologyCategory, AcademicLevel } from '../../types';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import { writeCourseProgressMap } from '../../services/courseProgressStore';
import { resetStickyState } from '../../services/stickyState';

const course = (id: string, title: string, progress: number) => ({
  id, title, instructor: `讲师${id}`,
  category: TheologyCategory.NT, level: AcademicLevel.BTH,
  thumbnail: '', progress, totalLessons: 12,
  completedLessons: progress > 0 ? 1 : 0,
}) as any;

let host: HTMLDivElement;
let root: Root;

const mount = async (courses: unknown[]) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <CoursesView
        courses={courses as any}
        onAddCourse={() => {}}
        onUpdateCourse={() => {}}
        onCourseClick={() => {}}
        onOpenPocketTheology={() => {}}
      />,
    );
  });
};
/** 「继续上次学习」那张卡自己那一段。 */
const heroSection = () => [...host.querySelectorAll('section')]
  .find(s => (s.textContent || '').includes('继续上次学习')) || null;
const heroText = () => heroSection()?.textContent ?? '';

beforeEach(() => {
  resetStickyState();
  localStorage.clear();
  setScopedIdentity('userA');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  act(() => root.unmount()); host.remove();
  localStorage.clear(); setScopedIdentity(null); vi.restoreAllMocks();
});

describe('「继续上次学习」要指着上次真的在学的那门', () => {
  it('★ 同时在学三门：指最近学的那门，不是目录里第一门', async () => {
    writeCourseProgressMap({
      c1: { progress: 5, completedLessons: 1, updatedAt: '2026-06-01T00:00:00.000Z' },
      c2: { progress: 20, completedLessons: 2, updatedAt: '2026-07-01T00:00:00.000Z' },
      c3: { progress: 80, completedLessons: 9, updatedAt: '2026-09-13T00:00:00.000Z' },
    }, 'userA');

    await mount([course('c1', '很久没碰的那门', 5), course('c2', '中间那门', 20), course('c3', '昨天在学的那门', 80)]);

    expect(heroSection(), '这张卡没出现').not.toBeNull();
    expect(heroText(), '指的是目录里第一门，不是上次在学的那门').toContain('昨天在学的那门');
    expect(heroText()).not.toContain('很久没碰的那门');
  });

  it('★ 换成乙：读的是乙自己那本账，不是甲的', async () => {
    writeCourseProgressMap({
      c1: { progress: 5, completedLessons: 1, updatedAt: '2026-09-13T00:00:00.000Z' },
    }, 'userA');                                   // 甲最近学的是 c1
    setScopedIdentity('userB');
    writeCourseProgressMap({
      c1: { progress: 5, completedLessons: 1, updatedAt: '2026-06-01T00:00:00.000Z' },
      c3: { progress: 80, completedLessons: 9, updatedAt: '2026-09-12T00:00:00.000Z' },
    }, 'userB');                                   // 乙最近学的是 c3

    await mount([course('c1', '甲最近那门', 5), course('c3', '乙最近那门', 80)]);

    expect(heroText(), '拿甲的记录决定了乙看到什么').toContain('乙最近那门');
  });

  it('☐ 本机一条时间戳都没有（进度只来自服务端）：仍按原来的顺序（护栏）', async () => {
    await mount([course('c1', '目录里第一门', 5), course('c2', '第二门', 80)]);
    expect(heroText()).toContain('目录里第一门');
  });

  it('☐ 卡上不显示任何时间：那个时间只用来排序（护栏）', async () => {
    /* 进度表里的 updatedAt 是「进度更新被记下的时刻」，服务端那一条还可能是
       补报的时刻 —— 显示成「上次学习：X」就是把它说成了学习发生时间。
       所以这张卡上一个日期都不该出现（反例与契约缺口见
       tests/services/progressTimeMeaning.test.ts）。 */
    writeCourseProgressMap({
      c1: { progress: 80, completedLessons: 9, updatedAt: '2026-09-13T02:00:00.000Z' },
    }, 'userA');
    await mount([course('c1', '在学的那门', 80)]);

    expect(heroText()).toContain('在学的那门');
    expect(heroText(), '把进度更新时间显示成了日期').not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(heroText(), '出现了年份，多半是在显示时间').not.toContain('2026');
    expect(heroText(), '不该出现「上次学习于…」这类说法').not.toMatch(/学习于|上次学习时间/);
  });

  it('☐ 一门都没学过：这张卡不出现（护栏）', async () => {
    await mount([course('c1', '没学过的课', 0)]);
    expect(heroSection()).toBeNull();
  });
});
