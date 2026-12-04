import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 课程详情页「更多 → 复制链接」：**复制不成也弹「链接已复制」**。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「主要模块 · 课程（列表、详情、收藏、进度）」
 * 入口   课程详情页右上角「更多操作」→「复制链接」；
 *        以及「分享课程」在没有系统分享时退回的复制
 * ```
 *
 * ## 实现现状
 *
 * ```tsx
 * navigator.clipboard.writeText(window.location.href);   // 不等结果、也没有 API 检查
 * setShowShareToast(true);                               // 恒定的「链接已复制」
 * ```
 *
 * 与「支持学校」那几颗复制键（第九十二包）是同一类；这一处还多一个毛病：
 * 某些 WebView 里 `navigator.clipboard` 是 undefined，这一行当场抛错。
 *
 * 剪贴板是替身，不连任何服务。
 */

vi.mock('../../services/coursesService', () => ({
  listCourseFiles: async () => ({ ok: true, data: [] }),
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
let realClipboard: unknown;
const setClipboard = (impl: unknown) =>
  Object.defineProperty(navigator, 'clipboard', { value: impl, configurable: true, writable: true });

const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const toast = () => document.querySelector('[data-testid="share-toast"]');
const byLabel = (l: string) => host.querySelector(`button[aria-label="${l}"]`);
const btn = (re: RegExp) => [...host.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;
const click = async (el: Element | null, what: string) => {
  if (!el) throw new Error(`找不到「${what}」`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

const copyLink = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<CourseDetailView course={course} onUpdateCourse={() => {}} onBack={() => {}} />);
  });
  await settle();
  await click(byLabel('更多操作'), '更多操作');
  await click(btn(/^复制链接$/), '复制链接');
};

beforeEach(() => {
  realClipboard = (navigator as unknown as { clipboard: unknown }).clipboard;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  document.body.innerHTML = '';
  setClipboard(realClipboard);
  vi.restoreAllMocks();
});

describe('课程「复制链接」', () => {
  it('★ 剪贴板拒绝时不许说「链接已复制」', async () => {
    setClipboard({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
    await copyLink();

    expect(toast(), '点了却一句话都没有').not.toBeNull();
    expect(toast()!.textContent, '没复制成却说已复制').not.toContain('链接已复制');
    expect(toast()!.textContent).toMatch(/没能复制/);
  });

  it('★ 这台设备没有剪贴板 API：也要说，不许点了没反应', async () => {
    setClipboard(undefined);
    await copyLink();

    expect(toast(), '按钮点了毫无反应').not.toBeNull();
    expect(toast()!.textContent).not.toContain('链接已复制');
  });

  it('☐ 真复制成功才说「链接已复制」，并且确实写进去了（护栏）', async () => {
    const written: string[] = [];
    setClipboard({ writeText: async (v: string) => { written.push(v); } });
    await copyLink();

    expect(written.length, '没真往剪贴板里写').toBe(1);
    expect(toast()!.textContent).toContain('链接已复制');
  });
});
