import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 「课程试听」这一页说的话，和它点进去那一页的实情对不对得上。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   docs/project-memory/PRODUCT_OVERVIEW.md「主要模块 · 课程」
 *        以及首页快捷入口（Dashboard.tsx 第 190 行
 *        { icon: PlayCircle, title: '课程试听', sub: '体验精选课程',
 *          view: ViewState.COURSE_TRIAL }）
 * 入口   首页 → 课程试听 → 点任意课程 → 课程详情
 * 组件   components/TrialCoursesView.tsx（**全仓零测试覆盖**）
 * ```
 *
 * ## 已有证据（不重复跑）
 *
 * `CourseDetailView` 在第三十五包（`c1f9950`）已经把假播放器撤掉，并如实写着
 * 「这门课还没有可以播放的内容 / 学院把课程视频接进来之前，这里放不了课」。
 * `OPEN_ISSUES` ③ 也记着「课程视频没有播放源」，属需要媒体后端与版权的第三类。
 *
 * ## 这一页与那一页对不上
 *
 * ```
 * 横幅   「点击任意课程即可查看介绍、试听内容并下载讲义」
 *        —— 没有任何可播放的内容；讲义也要看这门课有没有
 * 卡片   缩略图上盖着 ▶，右侧 CTA 写「试听」
 *        —— 两处都在承诺播放，点进去却是「还没有可以播放的内容」
 * 缩略图 只读 course.thumbnail，不认 course.thumbnailImageId
 *        —— 图片存在 IndexedDB 时 thumbnail 是空串（见 CoursesView 新增课程那段），
 *           渲染成 <img src="">；同一个仓里 CoursesView 用 ThumbnailTile 解决过
 * ```
 *
 * 合成课程数据，不连任何服务。
 */

import TrialCoursesView from '../../components/TrialCoursesView';
import { TheologyCategory, AcademicLevel } from '../../types';

const course = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  title: '马太福音',
  instructor: '李牧师',
  category: TheologyCategory.NT,
  level: AcademicLevel.BTH,
  thumbnail: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
  progress: 0,
  totalLessons: 12,
  completedLessons: 0,
  ...over,
}) as any;

let host: HTMLDivElement;
let root: Root;
const onCourseClick = vi.fn();
const onBack = vi.fn();

const mount = async (courses: unknown[]) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<TrialCoursesView courses={courses as any} onBack={onBack} onCourseClick={onCourseClick} />);
  });
};
const text = () => host.textContent ?? '';

beforeEach(() => { onCourseClick.mockReset(); onBack.mockReset(); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('课程试听：不许承诺一个点进去就没有的东西', () => {
  it('★ 横幅不许说「试听内容」，要跟详情页一个口径：现在没有可播放的视频', async () => {
    await mount([course()]);
    expect(text(), '承诺了点进去并不存在的「试听内容」').not.toContain('试听内容');
    expect(text(), '没跟详情页同一个口径说清楚现在放不了课').toContain('还没有可以播放的');
  });

  it('★ 卡片上不许摆播放键，CTA 也不许写成播放承诺', async () => {
    await mount([course()]);
    expect(host.querySelector('.lucide-play'), '缩略图上盖着一个 ▶，点进去没有东西可播').toBeNull();
    const ctas = [...host.querySelectorAll('span')].map(s => (s.textContent || '').trim());
    expect(ctas, 'CTA 仍然是「试听」这种播放承诺').not.toContain('试听');
    expect(ctas, '要给一个说得出口的去处').toContain('查看课程');
  });

  it('★ 封面存在 IndexedDB 时不许渲染空 src', async () => {
    await mount([course({ thumbnail: '', thumbnailImageId: 'img-1' })]);
    const img = host.querySelector('img');
    expect(img, '这门课连封面元素都没渲染').not.toBeNull();
    expect(img!.getAttribute('src') || '', '封面在 IndexedDB 里，这里渲染成了空图').not.toBe('');
  });

  it('☐ 点一张卡仍然打开这门课（护栏：入口别修坏了）', async () => {
    await mount([course()]);
    const card = [...host.querySelectorAll('button')].find(b => (b.textContent || '').includes('马太福音'));
    await act(async () => { card!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onCourseClick).toHaveBeenCalledWith('c1');
  });

  it('☐ 一门都没有时仍然有交代（护栏）', async () => {
    await mount([course({ level: AcademicLevel.MDIV })]);
    expect(text()).toContain('暂无');
  });
});
