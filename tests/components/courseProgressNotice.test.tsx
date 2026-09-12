import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 学习进度同步失败那一行。
 *
 * 关键差别：进度**没有本机持久化**，所以措辞不能照搬成长档案那句
 * 「这台设备上的记录还在」—— 这里失败之后重开 App 进度就没了。
 */

let status: { state: string; reason?: string; retryable?: boolean; meta?: { courseId: string } } = { state: 'idle' };
let listener: ((s: unknown) => void) | null = null;
const retryMock = vi.fn();

/* 契约：每门课一个桶，取状态与订阅都要带 courseId。 */
vi.mock('../../services/courseProgressSync', () => ({
  getCourseProgressStatus: (id: string) => (status.meta?.courseId === id ? status : { state: 'idle' }),
  subscribeCourseProgress: (_id: string, fn: (s: unknown) => void) => { listener = fn; return () => { listener = null; }; },
  retryCourseProgress: (...a: unknown[]) => retryMock(...a),
}));

import CourseProgressNotice from '../../components/CourseProgressNotice';

let host: HTMLDivElement;
let root: Root;
const mount = async (courseId = 'c1') => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<CourseProgressNotice courseId={courseId} />); });
};
const text = () => host.textContent ?? '';
const notice = () => host.querySelector('[data-testid="course-progress-notice"]');

beforeEach(() => { status = { state: 'idle' }; listener = null; retryMock.mockReset(); retryMock.mockResolvedValue(undefined); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('学习进度同步提示', () => {
  it('★ 没失败不显示', async () => {
    status = { state: 'synced', meta: { courseId: 'c1' } };
    await mount();
    expect(notice()).toBeNull();
  });

  it('★ 别的课失败了不挂在这一页', async () => {
    status = { state: 'failed', reason: 'unavailable', retryable: true, meta: { courseId: 'c9' } };
    await mount('c1');
    expect(notice()).toBeNull();
  });

  it('★ 403：说清没存到账号，并说明重开会回到上次保存的位置', async () => {
    status = { state: 'failed', reason: 'forbidden', retryable: true, meta: { courseId: 'c1' } };
    await mount('c1');
    expect(text()).toContain('没有这项操作的权限');
    expect(text()).toContain('重开 App 后会回到上次保存的位置');
    /* 不许照搬成长档案那句 —— 这里本机并没有留着 */
    expect(text()).not.toContain('这台设备上的记录还在');
  });

  it('★ 连不上：只说不确定，不断言没记上', async () => {
    status = { state: 'failed', reason: 'network', retryable: true, meta: { courseId: 'c1' } };
    await mount('c1');
    expect(text()).toContain('是否已记上还不确定');
  });

  it('★ 重试可点且真的调用', async () => {
    status = { state: 'failed', reason: 'unavailable', retryable: true, meta: { courseId: 'c1' } };
    await mount('c1');
    const b = [...host.querySelectorAll('button')].find(x => /重试保存进度/.test(x.textContent || ''));
    expect(b).not.toBeUndefined();
    await act(async () => { b!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(retryMock).toHaveBeenCalledWith('c1');   // 重试的是这门课
    expect(parseInt(b!.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
  });

  it('★ 订阅到成功就消失', async () => {
    status = { state: 'failed', reason: 'unavailable', retryable: true, meta: { courseId: 'c1' } };
    await mount('c1');
    expect(notice()).not.toBeNull();
    await act(async () => { listener?.({ state: 'synced', meta: { courseId: 'c1' } }); });
    expect(notice()).toBeNull();
  });
});
