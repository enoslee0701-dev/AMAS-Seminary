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

  it('★ 403：说清没存到账号；本机也没有这门课时说明重开就没了', async () => {
    /* 本机留存是后来才有的（第四十六包）。这条用例原来的前提是「本机从不留存」，
       现在改成：这一次没有任何本机记录 —— 措辞照实说设备上没有、重开就没了。 */
    status = { state: 'failed', reason: 'forbidden', retryable: true, meta: { courseId: 'c1', progress: 40, completedLessons: 2, localSaved: false } } as typeof status;
    await mount('c1');
    expect(text()).toContain('没有这项操作的权限');
    expect(text()).toContain('设备上也没有这门课的进度');
    expect(text()).toContain('重开 App 后这次的进度就没了');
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


describe('这一次到底存下了没有（监督在 5cf84d9 上指出）', () => {
  /**
   * 判据不是「本机有没有这门课的记录」，而是**这一次写入的结果**。
   * 反例：旧的 20% 早已落盘 → 这次 40% 本机写失败、云同步也失败 →
   * 记录还在（20%），上一版据此说「这次已经记下了，重开还在」，是假的。
   */
  const failed = (reason: string, meta: Record<string, unknown>) => {
    status = { state: 'failed', reason, retryable: true, meta: { courseId: 'c1', ...meta } } as typeof status;
  };

  it('★ 反例：旧记录在、这次没写成 —— 不许说「这次已经记下了」', async () => {
    saveCourseProgress('c1', 20, 1);                       // 上一次落过盘
    failed('not-configured', { progress: 40, completedLessons: 2, localSaved: false });
    await mount('c1');
    expect(text(), '这次没存成').toContain('没能');
    expect(text(), '要说明设备上留着的是旧的那份').toContain('上一次那份');
    expect(text()).toContain('已完成 1 节');
    expect(text()).toContain('20%');
    expect(text()).not.toContain('这次的进度已经记在这台设备上');
  });

  it('★ 这次真存成了：才说记下了、重开还在', async () => {
    saveCourseProgress('c1', 60, 3);
    failed('not-configured', { progress: 60, completedLessons: 3, localSaved: true });
    await mount('c1');
    expect(text()).toContain('这次的进度已经记在这台设备上');
    expect(text()).toContain('换一台设备');
  });

  it('★ 本机一份都没有、这次也没写成：说清楚设备上没有这门课的进度', async () => {
    failed('not-configured', { progress: 40, completedLessons: 2, localSaved: false });
    await mount('c1');
    expect(text()).toContain('设备上也没有这门课的进度');
  });

  it('★ 调用方没给结果时按「不确定」说，不替它断言', async () => {
    saveCourseProgress('c1', 20, 1);
    failed('not-configured', { progress: 40, completedLessons: 2 });   // 没有 localSaved
    await mount('c1');
    expect(text()).toContain('不确定');
    expect(text()).not.toContain('这次的进度已经记在这台设备上');
  });

  it('★ 结果不明（network）时不替服务端断言，设备那半句照常分路', async () => {
    saveCourseProgress('c1', 60, 3);
    failed('network', { progress: 60, completedLessons: 3, localSaved: true });
    await mount('c1');
    expect(text()).toContain('账号那边是否已记上还不确定');
    expect(text()).toContain('这次的进度已经记在这台设备上');
    expect(text()).not.toContain('没有同步到你的账号');
  });

  it('★ 云端结果不确定时，不许断言「换一台设备看不到」（监督在 9abea50 上指出）', async () => {
    saveCourseProgress('c1', 60, 3);
    failed('network', { progress: 60, completedLessons: 3, localSaved: true });
    await mount('c1');
    expect(text()).toContain('账号那边是否已记上还不确定');
    expect(text(), 'network 可能云端已经收下了').not.toContain('换一台设备登录看不到');
    expect(text()).toContain('能不能看到');
  });

  it('★ 确定没送到账号时，才说得上换一台设备看不到', async () => {
    saveCourseProgress('c1', 60, 3);
    failed('not-configured', { progress: 60, completedLessons: 3, localSaved: true });
    await mount('c1');
    expect(text()).toContain('换一台设备登录看不到');
  });

  it('★ 提示里不出现 markdown 星号（普通 <p> 会原样显示）', async () => {
    saveCourseProgress('c1', 20, 1);
    failed('not-configured', { progress: 40, completedLessons: 2, localSaved: false });
    await mount('c1');
    expect(text()).not.toContain('**');
    expect(text()).not.toContain('*');
  });

  it('★ 只看这门课自己的那份', async () => {
    saveCourseProgress('c2', 90, 9);                        // 另一门课有留存
    failed('not-configured', { progress: 40, completedLessons: 2, localSaved: false });
    await mount('c1');
    expect(text()).toContain('设备上也没有这门课的进度');
  });
});
