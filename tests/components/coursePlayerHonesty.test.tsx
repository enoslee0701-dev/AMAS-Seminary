import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const listFilesMock = vi.fn();
vi.mock('../../services/coursesService', () => ({
  listCourseFiles: (...a: unknown[]) => listFilesMock(...a),
  uploadCourseFile: async () => ({ ok: false, reason: 'not-configured' }),
  downloadCourseFile: async () => ({ ok: false, reason: 'not-configured' }),
  isBackendConfigured: () => false,
}));
vi.mock('../../services/supabaseAuth', () => ({ fetchRoles: async () => [] }));

import CourseDetailView from '../../components/CourseDetailView';

/**
 * 课程详情页顶上那个「播放器」**什么都不播**。
 *
 * 全组件没有一个 `<video>`（也没有任何播放源：Course / 课节数据里都没有
 * 视频地址）。点「开始学习」之后出现的是：
 *
 * ```
 * 一个转圈的 spinner          看起来在缓冲
 * 一条停在 1/3 的进度条        看起来播了三分之一
 * 「04:20 / 45:00」           写死的已播时长
 * 暂停 / 继续 按钮             点了会切图标
 * ```
 *
 * 也就是说：**这一屏演的是「正在放课」**，而实际上一帧都没有。
 * ARCHITECTURE_RULES：未实现的能力不得伪装存在。
 *
 * 处置：不删课节列表、不动「标记完成」与进度上报（那是用户自己点的，
 * 跟播放无关），只把假的播放状态换成一句实话：视频还没接进来。
 *
 * 本机 fixture：服务层替身，不连后端。
 */

const course = {
  id: 'c_demo',
  title: '示例课程',
  instructor: '某老师',
  category: '圣经研究',
  progress: 0,
  totalLessons: 3,
  completedLessons: 0,
  thumbnail: '',
} as any;

let host: HTMLDivElement;
let root: Root;

const text = () => host.textContent ?? '';
const click = (el: Element | null | undefined) => {
  act(() => { el?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root.render(
      <CourseDetailView course={course} onUpdateCourse={() => {}} onBack={() => {}} />,
    );
  });
  await settle();
};

/** 点第一节课 —— 老代码会由此进入「播放中」。 */
const startFirstLesson = async () => {
  const btn = [...host.querySelectorAll('button')]
    .find(b => /开始学习|继续学习/.test((b.textContent || '').trim()));
  click(btn);
  await settle();
};

beforeEach(() => { listFilesMock.mockResolvedValue({ ok: true, data: [] }); });
afterEach(() => { if (root) act(() => root.unmount()); host?.remove(); document.body.innerHTML = ''; });

describe('课程播放器 · 没有可播的就别演在播', () => {
  it('★ 不再出现写死的已播时长', async () => {
    await mount();
    await startFirstLesson();
    expect(text()).not.toContain('04:20');
  });

  it('★ 照实说视频还没接进来', async () => {
    await mount();
    await startFirstLesson();
    expect(text()).toContain('还没有可以播放的内容');
  });

  it('★ 源码里不再有那个假的播放状态', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/CourseDetailView.tsx', 'utf8');
    /* 注释里还会提到 04:20（说明改掉的是什么），所以这里核的是**画出来的那几处**：
       写死的已播时长、停在 1/3 的进度条、以及撑着这一切的播放状态。 */
    expect(src, '写死的已播时长').not.toContain("04:20 / {currentLesson?.duration");
    expect(src, '停在 1/3 的假进度条').not.toContain("isPaused ? '33%' : undefined");
    expect(src, '没有实体的播放状态').not.toContain('const [isPlaying, setIsPlaying]');
  });

  it('★ 课节列表与「标记完成」照旧（那是用户自己点的）', async () => {
    await mount();
    const src = (await import('node:fs')).readFileSync('components/CourseDetailView.tsx', 'utf8');
    expect(src).toContain('toggleComplete');
    expect(src).toContain('onProgressChange');
  });
});
