import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 「学习资料」这一栏：**拿不到清单时，不许说成「这门课没有资料」**。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「主要模块 · 课程（列表、详情、收藏、进度）」；
 *        详情页上方那句「讲义可以在下面的『学习资料』里看」
 * 入口   底部导航「课程」→ 打开一门课 → 「学习资料」页签
 * ```
 *
 * ## 实现现状
 *
 * `listCourseFiles()` 原来对**所有**失败都返回 `[]` —— 没配后端、503、连不上、
 * 2xx 但形状不对，全都变成「空清单」。于是这一栏说的是：
 *
 * ```
 * 「该课程暂无可下载资料。以下为资料示例。」
 * ```
 *
 * 那是一句**我们没有依据的断言**：我们根本没问到。同 listCourses 那处
 * （第七十八包）是同一类。
 *
 * 服务层替身，不连后端。
 */

const listFilesMock = vi.fn();
vi.mock('../../services/coursesService', () => ({
  listCourseFiles: (...a: unknown[]) => listFilesMock(...a),
  uploadCourseFile: async () => ({ ok: false, reason: 'not-configured' }),
  downloadCourseFile: async () => ({ ok: false, reason: 'not-configured' }),
  fetchCourseFileBytes: async () => ({ ok: false, reason: 'not-configured' }),
  isBackendConfigured: () => false,
}));
vi.mock('../../services/supabaseAuth', () => ({ fetchRoles: async () => [] }));

import CourseDetailView from '../../components/CourseDetailView';

const course = {
  id: 'c_demo', title: '示例课程', instructor: '某老师', category: '圣经研究',
  progress: 0, totalLessons: 3, completedLessons: 0, thumbnail: '',
} as any;

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const status = () => host.querySelector('[data-testid="course-files-status"]');
const statusText = () => status()?.textContent ?? '';
const btn = (re: RegExp) => [...host.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;
const click = async (el: Element | null) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<CourseDetailView course={course} onUpdateCourse={() => {}} onBack={() => {}} />);
  });
  await settle();
  /* 切到「学习资料」页签。 */
  await click(btn(/^学习资料$/));
};

beforeEach(() => { listFilesMock.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { if (root) act(() => root.unmount()); host?.remove(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('学习资料：没问到就别说「这门课没有」', () => {
  it('★ 没配后端：不许说成「该课程暂无可下载资料」', async () => {
    listFilesMock.mockResolvedValue({ ok: false, reason: 'not-configured' });
    await mount();

    expect(statusText(), '没问到却说成这门课没有资料').not.toContain('暂无可下载资料');
    expect(statusText()).toContain('没有配置后端地址');
    /* 2026-12-04 起这里不再摆一列「示例」资料（方案 S0-03）：原来要说清「下面是示例」，
       现在要保证根本没有那一列。 */
    expect(text(), '不许再摆示例资料').not.toContain('• 示例');
    expect(text()).not.toContain('.pdf');
  });

  it('★ 503：说数据服务不可用，并给重试', async () => {
    listFilesMock.mockResolvedValue({ ok: false, reason: 'unavailable', status: 503 });
    await mount();

    expect(statusText()).toContain('暂时不可用');
    expect(statusText()).not.toContain('暂无可下载资料');
    const retry = btn(/重试加载学习资料/);
    expect(retry, '503 是可重试的，却没有重试入口').not.toBeNull();

    listFilesMock.mockResolvedValue({ ok: true, data: [{ id: 'f1', filename: '第一讲.pdf', size: 10, uploadedAt: 0 }] });
    await click(retry);
    expect(text(), '重试之后没把真资料列出来').toContain('第一讲.pdf');
    expect(status(), '已经拿到资料了还留着那条提示').toBeNull();
  });

  it('★ 连不上：说连不上，不说成没有资料', async () => {
    listFilesMock.mockResolvedValue({ ok: false, reason: 'network' });
    await mount();
    expect(statusText()).toContain('连不上服务器');
    expect(statusText()).not.toContain('暂无可下载资料');
  });

  it('☐ 真的问到了、就是没有：这时才说「该课程暂无可下载资料」（护栏）', async () => {
    listFilesMock.mockResolvedValue({ ok: true, data: [] });
    await mount();
    expect(statusText()).toContain('暂无可下载资料');
    expect(statusText(), '问到了还说成加载失败').not.toContain('没有完成');
  });

  it('☐ 有真资料时不出现那条提示（护栏）', async () => {
    listFilesMock.mockResolvedValue({ ok: true, data: [{ id: 'f1', filename: '第一讲.pdf', size: 10, uploadedAt: 0 }] });
    await mount();
    expect(status()).toBeNull();
    expect(text()).toContain('第一讲.pdf');
  });
});
