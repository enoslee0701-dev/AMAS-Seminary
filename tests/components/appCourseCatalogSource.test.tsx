import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 真实 App 接线：**拿不到学院课程目录时，课程页说的是不是实话**。
 *
 * 上一层（tests/components/coursesCatalogHonesty.test.tsx）验的是那条横幅本身。
 * 这里验的是接线：App 启动请求失败之后，来源判定对不对、横幅到底出不出得来。
 *
 * ```
 * 入口   底部导航「课程」
 * 来源   `listCourses()` 现在带失败原因回来；来源那一笔记在
 *        services/courseCatalogSource（amas_courses_fetched_at），
 *        **只有服务端目录真的到手时才写**
 * ```
 *
 * 为什么不能只看「有没有缓存」：`amas_courses` 是屏幕上有什么就写什么，
 * 第一次离线打开时写进去的正是内置示例课。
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
  listCourseFiles: async () => [],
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
import { CATALOG_FETCHED_KEY } from '../../services/courseCatalogSource';

const COURSE = {
  id: 'c_1cor', title: '哥林多前书', instructor: '某老师', category: '圣经研究',
  level: '学士', thumbnail: '', totalLessons: 10, progress: 0, completedLessons: 0,
};

let host: HTMLDivElement;
let root: Root;
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

const mountApp = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<App />); });
  await settle();
};
/** 开屏页：真实 App 一进来是 SplashView，点掉它才到主界面。 */
const passSplash = async () => {
  const go = [...host.querySelectorAll('button')]
    .find(b => /差遣我/.test(b.textContent || ''));
  if (go) {
    await act(async () => { go.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
  }
};
/** 点底部导航「课程」。（跑测时 happy-dom 的 navigator.language 是 en-US，
    i18n 因此选了英文 —— 两种标签都认，不为一个夹具细节改产品语言判定。） */
const goCourses = async () => {
  await passSplash();
  const tab = [...host.querySelectorAll('button')]
    .find(b => ['课程', 'Courses'].includes((b.textContent || '').trim()));
  if (!tab) throw new Error('底部导航里找不到「课程」');
  await act(async () => { tab.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
  await waitFor(coursesViewUp, '课程页没挂上来');
};
const banner = () => host.querySelector('[data-testid="course-catalog-status"]');

/** 轮询到条件成立（CoursesView 是 React.lazy 的，目录状态又比它晚一拍）。 */
const waitFor = async (ok: () => boolean, msg: string) => {
  for (let i = 0; i < 60; i += 1) {
    if (ok()) return;
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  }
  throw new Error(msg);
};
const coursesViewUp = () => host.querySelector('[data-testid="courses-view"]') !== null;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('amas_current_user', JSON.stringify({ id: 'userA', name: '甲', role: 'student' }));
  setScopedIdentity('userA');
  listCoursesMock.mockReset();
  listMyProgressMock.mockReset().mockResolvedValue({});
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

describe('真实 App：课程目录的来源要说得出口', () => {
  it('★ 从来没拿到过学院目录（503）：课程页明说这是内置示例课', async () => {
    listCoursesMock.mockResolvedValue({ ok: false, reason: 'unavailable', status: 503 });
    await mountApp();
    await goCourses();

    await waitFor(() => banner() !== null, '一屏示例课，界面一个字都不说');
    expect(banner()!.textContent).toContain('内置的示例课程');
    expect(banner()!.textContent).toContain('暂时不可用');
  });

  it('★ 上次在线拿到过：这次拿不到就说「上次存下的学院目录」，不是示例', async () => {
    localStorage.setItem(CATALOG_FETCHED_KEY, '2026-09-13T02:00:00.000Z');
    listCoursesMock.mockResolvedValue({ ok: false, reason: 'network' });
    await mountApp();
    await goCourses();

    await waitFor(() => banner() !== null, '拿不到目录，界面一个字都不说');
    expect(banner()!.textContent).toContain('上次在线时存下的学院课程目录');
    expect(banner()!.textContent, '把上次存下的学院目录说成了示例').not.toContain('示例课程');
  });

  it('★ 真拿到了：什么都不说，并记下「拿到过」这一笔', async () => {
    listCoursesMock.mockResolvedValue({ ok: true, data: [COURSE] });
    await mountApp();
    await goCourses();

    /* 先等「拿到过」那一笔落下 —— 有它才说明启动那一趟真的跑完了，
       这时候断言「没有横幅」才有意义（不然是等不够的假绿）。 */
    await waitFor(() => localStorage.getItem(CATALOG_FETCHED_KEY) !== null,
      '没记下「拿到过」，下次离线会被当成示例');
    await waitFor(coursesViewUp, '课程页没挂上来');
    expect(banner(), '真拿到学院目录了还吓唬人').toBeNull();
  });

  it('★ 服务端给的就是空目录：那是实情，不记成失败、也不拿缓存冒充', async () => {
    listCoursesMock.mockResolvedValue({ ok: true, data: [] });
    await mountApp();
    await goCourses();

    await waitFor(() => localStorage.getItem(CATALOG_FETCHED_KEY) !== null,
      '空目录是服务端给的实情，也该记成「拿到过」');
    await waitFor(coursesViewUp, '课程页没挂上来');
    expect(banner(), '空目录不是失败，不该出现来源横幅').toBeNull();
  });
});
