import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 真实 App 启动之后，「继续上次学习」还指不指得对。
 *
 * ## 这一条要复现的路径
 *
 * ```ts
 * const base = mergeProgress(readCourseProgress(), myProgress);   // 本机 + 服务端
 * writeCourseProgressMap(base, owner);                            // ← 写回盘上
 * ```
 *
 * 服务端那份**不带时间戳**（GET /api/courses/progress 只回
 * { progress, completedLessons }）。它更靠前时，上一版整条换成服务端那份，
 * 本机记的「上次学习时间」就没了 —— 而这一步是**写盘**的。
 *
 * 于是：昨天在这台设备上学的那门课，只要服务端那边又往前走了一点
 * （另一台设备上学的、或上报成功后服务端记得更全），重开 App 之后它就变成
 * 「没有时间」的那一档，「继续上次学习」反而去指几个月前那门。
 *
 * 不连后端、不碰真实账号、不发真实请求。
 */

const listCoursesMock = vi.fn();
const listMyProgressMock = vi.fn();

vi.mock('../../services/coursesService', () => ({
  listCourses: (...a: unknown[]) => listCoursesMock(...a),
  listMyProgress: (...a: unknown[]) => listMyProgressMock(...a),
  createCourse: async () => ({ ok: false, reason: 'not-configured' }),
  updateCourse: async () => ({ ok: false, reason: 'not-configured' }),
  setCourseProgress: async () => ({ ok: false, reason: 'not-configured' }),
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
vi.mock('../../services/courseProgressSync', () => ({
  pushCourseProgress: async () => {},
  getCourseProgressStatus: () => ({ state: 'idle' }),
  subscribeCourseProgress: () => () => {},
  retryCourseProgress: async () => {},
}));

import App from '../../App';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import { writeCourseProgressMap, readCourseProgress } from '../../services/courseProgressStore';

const catalog = [
  { id: 'c1', title: '几个月前那门', instructor: '讲师一', category: '圣经研究', level: '学士', thumbnail: '', totalLessons: 10, progress: 0, completedLessons: 0 },
  { id: 'c3', title: '昨天在学那门', instructor: '讲师三', category: '圣经研究', level: '学士', thumbnail: '', totalLessons: 10, progress: 0, completedLessons: 0 },
  { id: 'c5', title: '另一台设备刚学那门', instructor: '讲师五', category: '圣经研究', level: '学士', thumbnail: '', totalLessons: 10, progress: 0, completedLessons: 0 },
];
const OLD = '2026-06-01T00:00:00.000Z';
const YESTERDAY = '2026-09-13T00:00:00.000Z';
const TODAY = '2026-09-14T08:00:00.000Z';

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

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('amas_current_user', JSON.stringify({ id: 'userA', name: '甲', role: 'student' }));
  setScopedIdentity('userA');
  listCoursesMock.mockReset().mockResolvedValue({ ok: true, data: catalog });
  listMyProgressMock.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  document.body.innerHTML = '';
  localStorage.clear();
  setScopedIdentity(null);
  vi.restoreAllMocks();
});

describe('重启之后「继续上次学习」', () => {
  it('★ 服务端那份更靠前（不带时间戳）：本机记的那个时间不许被写没，卡还得指对', async () => {
    /* 这台设备上：几个月前学过 c1，昨天学的是 c3。 */
    writeCourseProgressMap({
      c1: { progress: 30, completedLessons: 3, updatedAt: OLD },
      c3: { progress: 60, completedLessons: 6, updatedAt: YESTERDAY },
    }, 'userA');
    /* 服务端对 c3 记得更全（比如上报成功之后又在别处学了一点），且不带时间戳。 */
    listMyProgressMock.mockResolvedValue({ ok: true, data: {
      c1: { progress: 30, completedLessons: 3 },
      c3: { progress: 80, completedLessons: 8 },
    } });

    await bootToCourses();
    await waitFor(() => /80% 完成|60% 完成|30% 完成/.test(host.textContent || ''), '进度还没合进来');

    const disk = readCourseProgress();
    expect(disk.c3.progress, '服务端更靠前，进度要按服务端的').toBe(80);
    expect(disk.c3.updatedAt, '写回盘上时把本机记的「上次学习时间」弄丢了').toBe(YESTERDAY);

    expect(heroText(), '「继续上次学习」指去了几个月前那门').toContain('昨天在学那门');
    expect(heroText()).not.toContain('几个月前那门');
  });

  it('★ 两台设备：另一台上后学的那次进度没涨、时间更晚 —— 卡要指那一门', async () => {
    /* 这台设备：昨天学的 c3。另一台设备：今天又看了 c5 的同一节，进度没涨，
       服务端那条因此是「进度相同、时间更晚」（服务端现在会把 updatedAt 带回来）。 */
    writeCourseProgressMap({
      c3: { progress: 60, completedLessons: 6, updatedAt: YESTERDAY },
      c5: { progress: 40, completedLessons: 4, updatedAt: OLD },
    }, 'userA');
    listMyProgressMock.mockResolvedValue({ ok: true, data: {
      c3: { progress: 60, completedLessons: 6 },
      c5: { progress: 40, completedLessons: 4, updatedAt: TODAY },   // 进度打平、时间更晚
    } });

    await bootToCourses();
    await waitFor(() => /40% 完成|60% 完成/.test(host.textContent || ''), '进度还没合进来');

    expect(readCourseProgress().c5.updatedAt, '进度打平就把更晚的那次学习时间丢了').toBe(TODAY);
    expect(heroText(), '「继续上次学习」没跟上另一台设备那次').toContain('另一台设备刚学那门');
  });

  it('☐ 服务端没有新东西：一切照旧（护栏）', async () => {
    writeCourseProgressMap({
      c1: { progress: 30, completedLessons: 3, updatedAt: OLD },
      c3: { progress: 60, completedLessons: 6, updatedAt: YESTERDAY },
    }, 'userA');
    listMyProgressMock.mockResolvedValue({ ok: true, data: {} });

    await bootToCourses();
    await waitFor(() => /60% 完成/.test(host.textContent || ''), '进度没贴上屏幕');

    expect(readCourseProgress().c3.updatedAt).toBe(YESTERDAY);
    expect(heroText()).toContain('昨天在学那门');
  });
});
