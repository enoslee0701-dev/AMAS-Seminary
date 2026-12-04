import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 真实入口整条：**点「标记为已完成」→ 时间在那一刻落盘 → 重开 App → 卡片指这门**。
 *
 * ## 为什么补这一条
 *
 * 前面几包各覆盖了一段，但没有一条是从**真实的课节勾选**走到**重开后的卡片**：
 *
 * ```
 * coursePlayerHonesty          课程详情页（没有播放源那一块）
 * appBootLastStudied           启动合并 + 卡片 —— 但进度是直接写进 store 的，
 *                              不是点出来的
 * coursesContinueLearning      卡片挑课（组件层，进度也是直接写的）
 * ```
 *
 * 监督批次 017 要核的两件事正好在这条链上：
 *
 * ```
 * updated_at 的触发时刻   本机那条是不是在**点下去那一刻**写的
 *                         （而不是启动 / 同步那一刻）
 * 重开后的卡片选择        重开之后「继续上次学习」是不是指这门
 * ```
 *
 * 不连后端、不碰真实账号、不发真实请求。
 */

const listCoursesMock = vi.fn();
const listMyProgressMock = vi.fn();
const setCourseProgressMock = vi.fn();

vi.mock('../../services/coursesService', () => ({
  listCourses: (...a: unknown[]) => listCoursesMock(...a),
  listMyProgress: (...a: unknown[]) => listMyProgressMock(...a),
  createCourse: async () => ({ ok: false, reason: 'not-configured' }),
  updateCourse: async () => ({ ok: false, reason: 'not-configured' }),
  setCourseProgress: (...a: unknown[]) => setCourseProgressMock(...a),
  listCourseFiles: async () => ({ ok: true, data: [] }),
  uploadCourseFile: async () => ({ ok: false, reason: 'not-configured' }),
  downloadCourseFile: async () => ({ ok: false, reason: 'not-configured' }),
  isBackendConfigured: () => true,
}));
vi.mock('../../services/authService', () => ({
  getAccessToken: () => 'token',
  getCurrentUser: () => ({ id: 'userA', name: '甲' }),
  me: async () => null,
  logout: async () => {},
  fetchAuthed: async () => new Response('{}', { status: 200 }),
  changePassword: async () => ({ ok: false }),
  updateMe: async () => ({ ok: false }),
}));
vi.mock('../../services/announcementsService', () => ({
  listAnnouncements: async () => ({ ok: false, reason: 'not-configured' }),
}));

import App from '../../App';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import { writeCourseProgressMap, readCourseProgress } from '../../services/courseProgressStore';

const catalog = [
  { id: 'c_old', title: '很久以前那门', instructor: '讲师甲', category: '圣经研究', level: '学士', thumbnail: '', totalLessons: 10, progress: 0, completedLessons: 0 },
  { id: 'c_hebrews', title: '现在要学那门', instructor: '讲师乙', category: '圣经研究', level: '学士', thumbnail: '', totalLessons: 10, progress: 0, completedLessons: 0 },
];
const LONG_AGO = '2026-01-01T00:00:00.000Z';

let host: HTMLDivElement;
let root: Root;
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const waitFor = async (ok: () => boolean, msg: string | (() => string)) => {
  for (let i = 0; i < 300; i += 1) {
    if (ok()) return;
    await act(async () => { await new Promise(r => setTimeout(r, 1)); });
  }
  throw new Error(typeof msg === 'function' ? msg() : msg);
};
const btn = (re: RegExp) => [...host.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;
const byLabel = (label: string) => host.querySelector(`button[aria-label="${label}"]`);
/** 课程行是 role="button" 的 div（键盘可达那一版），不是 <button>。 */
const courseRow = (title: string) =>
  host.querySelector(`[role="button"][aria-label="打开课程 ${title}"]`);
const click = async (el: Element | null, what: string) => {
  if (!el) throw new Error(`找不到「${what}」`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const heroText = () => ([...host.querySelectorAll('section')]
  .find(s => (s.textContent || '').includes('继续上次学习'))?.textContent) ?? '';

const bootToCourses = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<App />); });
  await settle();
  await click(btn(/差遣我/), '开屏页');
  await click([...host.querySelectorAll('button')]
    .find(b => ['课程', 'Courses'].includes((b.textContent || '').trim())) || null, '底部导航「课程」');
  await waitFor(() => host.querySelector('[data-testid="courses-view"]') !== null, '课程页没挂上来');
};
const closeApp = () => { act(() => root.unmount()); host.remove(); };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('amas_current_user', JSON.stringify({ id: 'userA', name: '甲', role: 'student' }));
  setScopedIdentity('userA');
  listCoursesMock.mockReset().mockResolvedValue({ ok: true, data: catalog });
  listMyProgressMock.mockReset().mockResolvedValue({ ok: true, data: {} });   // C-018：带原因返回
  setCourseProgressMock.mockReset().mockResolvedValue({ ok: false, reason: 'not-configured' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  try { act(() => root.unmount()); } catch { /* 用例自己关过 */ }
  host?.remove();
  document.body.innerHTML = '';
  localStorage.clear();
  setScopedIdentity(null);
  vi.restoreAllMocks();
});

describe('标记完成 → 落盘时刻 → 重开之后的卡片', () => {
  it('★ 点下去那一刻就把时间记在这台设备上，重开之后卡片指这门', async () => {
    /* 这台设备上：很久以前学过另一门。 */
    writeCourseProgressMap({
      c_old: { progress: 40, completedLessons: 4, updatedAt: LONG_AGO },
    }, 'userA');

    const before = new Date().toISOString();
    await bootToCourses();

    /* 真实入口：点开「现在要学那门」，在课节列表里点「标记为已完成」。 */
    await click(courseRow('现在要学那门'), '课程卡');
    await waitFor(() => byLabel('标记为已完成') !== null, '课程详情页没出现课节的完成按钮');
    await click(byLabel('标记为已完成'), '标记为已完成');

    const after = new Date().toISOString();
    const saved = readCourseProgress().c_hebrews;
    expect(saved, '点了「标记为已完成」却没往这台设备上写').toBeTruthy();
    /* 课节表里本来就有标成 completed 的（CourseDetailView 的 seedCount 会把它们
       算进去），所以这里不钉死具体数字，只要求「这台设备上确实记下了完成节数」。
       本包要核的是**时间的触发时刻**与**重开后的卡片**。 */
    expect(saved.completedLessons, '完成节数没记上').toBeGreaterThanOrEqual(1);
    expect(saved.updatedAt, '没有记下时间').toBeTruthy();
    expect(saved.updatedAt! >= before && saved.updatedAt! <= after,
      `时间不是点下去那一刻写的：${saved.updatedAt}`).toBe(true);

    /* 重开 App：目录照旧，服务端没有更新的东西。 */
    closeApp();
    await bootToCourses();

    await waitFor(() => heroText().length > 0, '重开之后没有「我的学习进度」那张卡');
    expect(heroText(), '重开之后卡片没指刚学的那门').toContain('现在要学那门');
    expect(heroText()).not.toContain('很久以前那门');
  });

  it('☐ 上报服务端失败也不影响这台设备上记下的那一份（护栏）', async () => {
    setCourseProgressMock.mockResolvedValue({ ok: false, reason: 'network' });
    await bootToCourses();
    await click(courseRow('现在要学那门'), '课程卡');
    await waitFor(() => byLabel('标记为已完成') !== null, '课程详情页没出现课节的完成按钮');
    await click(byLabel('标记为已完成'), '标记为已完成');

    expect(readCourseProgress().c_hebrews?.completedLessons, '云端失败把本机那份也带没了')
      .toBeGreaterThanOrEqual(1);
  });
});
