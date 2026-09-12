import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 学习进度同步失败那一行。
 *
 * 原来这里的前提是「进度**没有本机持久化**」，所以措辞是「重开 App 会回到上次
 * 保存的位置」。现在进度会先记进这台设备（services/courseProgressStore，
 * 按账号分桶），那句话就得按**这门课本机到底留没留下**分两路说 ——
 * 留下了还照旧说「会回到上次保存的位置」就是假的。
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
import { setScopedIdentity } from '../../services/scopedLocalStore';
import { saveCourseProgress } from '../../services/courseProgressStore';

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

beforeEach(() => {
  status = { state: 'idle' }; listener = null; retryMock.mockReset(); retryMock.mockResolvedValue(undefined);
  localStorage.clear();
  setScopedIdentity('userA');
});
afterEach(() => {
  act(() => root.unmount()); host.remove();
  localStorage.clear(); setScopedIdentity(null);
});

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


describe('本机留没留下，说法要跟着变', () => {
  const failed = (reason: string) => { status = { state: 'failed', reason, retryable: true, meta: { courseId: 'c1' } }; };

  it('★ 本机记下了：不许再说「会回到上次保存的位置」', async () => {
    saveCourseProgress('c1', 60, 3);
    failed('not-configured');                 // 确定没送到账号
    await mount('c1');
    expect(text()).toContain('这台设备上已经记下了');
    expect(text()).not.toContain('会回到上次保存的位置');
    expect(text(), '换设备看不到这件事要说').toContain('换一台设备');
  });

  it('★ 本机也没记下：才是原来那句', async () => {
    failed('not-configured');
    await mount('c1');
    expect(text()).toContain('这台设备上也没能记下');
    expect(text()).toContain('会回到上次保存的位置');
  });

  it('★ 结果不明时同样分两路，且不替服务端断言', async () => {
    saveCourseProgress('c1', 60, 3);
    failed('network');                        // 可能已经记上了
    await mount('c1');
    expect(text()).toContain('是否已记上还不确定');
    expect(text()).toContain('这台设备上已经记下了');
    expect(text()).not.toContain('没有存到你的账号');
  });

  it('★ 只看这门课自己的本机留存', async () => {
    saveCourseProgress('c2', 90, 9);          // 另一门课有留存
    failed('not-configured');
    await mount('c1');
    expect(text()).toContain('这台设备上也没能记下');
  });
});
