import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 课程列表：**结果多于 8 门时被悄悄截掉，而且没有任何入口能看到其余的**。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「主要模块 · 课程（列表、详情、收藏、进度）」
 * 入口   底部导航「课程」→ 首屏那一列课程；表头右边的「我的学习 / 全部课程」开关
 * ```
 *
 * ## 实现现状（components/CoursesView.tsx）
 *
 * ```tsx
 * (activeLevel === '全部' && !searchQuery.trim()
 *    ? visibleCourses.slice(0, 8)
 *    : visibleCourses).map(...)
 * ```
 *
 * 标题是「精选课程」时，截断还能说得过去；可是**同一段代码在「我的课程」下
 * 也照截**：学过 10 门的人，「我的课程」只列 8 门，另外 2 门在这一页上根本
 * 不存在 —— 没有「查看全部」，标题旁也没有总数，唯一的找回办法是自己去搜索
 * 或钻进某个学位轨道。这不是文案问题，是这一页少给了东西。
 *
 * 合成课程数据，不连任何服务。
 */

import CoursesView from '../../components/CoursesView';
import { resetStickyState } from '../../services/stickyState';
import { TheologyCategory, AcademicLevel } from '../../types';

const mkCourses = (n: number, withProgress: boolean) =>
  Array.from({ length: n }, (_, i) => ({
    id: `c${i + 1}`,
    title: `课程编号${String(i + 1).padStart(2, '0')}`,
    instructor: `讲师${i + 1}`,
    category: TheologyCategory.NT,
    level: AcademicLevel.BTH,
    thumbnail: '',
    progress: withProgress ? 10 + i : 0,
    totalLessons: 12,
    completedLessons: withProgress ? 1 : 0,
  })) as any[];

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
const text = () => host.textContent ?? '';
const shownTitles = (n: number) =>
  Array.from({ length: n }, (_, i) => `课程编号${String(i + 1).padStart(2, '0')}`)
    .filter(t => text().includes(t));
const byText = (re: RegExp) => [...host.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;
const click = async (el: Element | null, what: string) => {
  if (!el) throw new Error(`找不到「${what}」`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};

beforeEach(() => {
  /* 「我的学习」开关记在 services/stickyState 的模块作用域里（不写盘）——
     用例之间必须清掉，否则上一条切过的开关会带到下一条。 */
  resetStickyState();
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); vi.restoreAllMocks(); });

describe('课程列表不许把结果悄悄截掉', () => {
  it('★ 学过 10 门：「我的课程」要 10 门都在，不许只给 8 门', async () => {
    await mount(mkCourses(10, true));
    await click(byText(/^我的学习$/), '我的学习');

    expect(text(), '开关没切到「我的课程」').toContain('我的课程');
    expect(shownTitles(10).length, '我自己学过的课被截掉了').toBe(10);
  });

  it('★ 「精选课程」只给前 8 门时，要能看到总数、也要能真的看全部', async () => {
    await mount(mkCourses(12, false));

    const all = byText(/查看全部/);
    expect(all, '截断了却没有任何入口看到其余的').not.toBeNull();
    expect((all!.textContent || ''), '没说清一共多少门').toContain('12');

    await click(all, '查看全部');
    expect(shownTitles(12).length, '点了「查看全部」还是只有 8 门').toBe(12);
  });

  it('☐ 一共就 8 门以内：不出现那个入口（护栏）', async () => {
    await mount(mkCourses(5, false));
    expect(byText(/查看全部/), '没截断也摆一个「查看全部」').toBeNull();
    expect(shownTitles(5).length).toBe(5);
  });

  it('☐ 搜索时本来就不截断（护栏）', async () => {
    await mount(mkCourses(12, false));
    /* 展开搜索：表头那个只有放大镜、没有文字的圆按钮。 */
    const openSearch = [...host.querySelectorAll('button')]
      .find(b => b.querySelector('svg') && (b.textContent || '').trim() === '');
    await click(openSearch ?? null, '展开搜索');
    const input = host.querySelector('input[type="text"]') as HTMLInputElement | null;
    expect(input, '展开之后没有搜索框').not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input!, '课程编号');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(shownTitles(12).length, '搜索结果被截断了').toBe(12);
  });
});
