import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import CoursesView from '../../components/CoursesView';
import { AcademicLevel, TheologyCategory } from '../../types';

/**
 * C-018 · 学习进度这次没同步上，得说一声。
 *
 * `listMyProgress()` 失败时返回 `{}`，App 就只拿本机那份去贴进度条 ——
 * 数据不假（本机确实存过），但**可能是旧的**：在别的设备上学的那几节不会出现，
 * 而界面一个字都不说，看起来就像「学院那边没有记录」。
 *
 * 合同：这一趟没取到就在课程页说明，并给一条重新取的路；取到了就什么都不说。
 */

const COURSE = {
  id: 'c1', title: '马太福音', instructor: '李牧师',
  category: TheologyCategory.NT, level: AcademicLevel.BTH,
  thumbnail: '', progress: 30, totalLessons: 12, completedLessons: 4,
} as any;

let host: HTMLDivElement;
let root: Root;
const onReloadCatalog = vi.fn();

const mount = async (progressFailed?: boolean) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <CoursesView
        courses={[COURSE]}
        onAddCourse={() => {}}
        onUpdateCourse={() => {}}
        onCourseClick={() => {}}
        onOpenPocketTheology={() => {}}
        catalog={{ source: 'server' }}
        onReloadCatalog={onReloadCatalog}
        progressFailed={progressFailed}
      />,
    );
  });
};
const text = () => host.textContent ?? '';
const retry = () => [...host.querySelectorAll('button')]
  .find(b => /重新取一次学习进度/.test(b.textContent || ''));

beforeEach(() => { onReloadCatalog.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('C-018 · 学习进度没取到', () => {
  it('★ 说清这次没取到、显示的是本机那份，并给重新取一次', async () => {
    await mount(true);
    expect(text()).toContain('这次没能从账号取到学习进度');
    expect(text()).toContain('这台设备上的那份');
    const btn = retry();
    expect(btn).toBeDefined();
    await act(async () => { btn!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onReloadCatalog).toHaveBeenCalledTimes(1);
  });

  it('☐ 取到了就什么都不说', async () => {
    await mount(false);
    expect(text()).not.toContain('这次没能从账号取到学习进度');
    expect(retry()).toBeUndefined();
  });

  it('☐ 老调用方不传这个 prop：不凭空多一条提示', async () => {
    await mount(undefined);
    expect(text()).not.toContain('这次没能从账号取到学习进度');
  });
});
