import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 课程启动进度**在真实 App 接线上**的交错验证（不另造小模型）。
 *
 * App 启动时会并发去拿目录与「我的进度」。这两个请求都带**发起时那个账号**的
 * 登录态；可响应回来是异步的，这中间账号可能已经换人（登出 / 切换）。
 * 那一刻 App 的处理是：
 *
 * ```
 * readCourseProgress()        读的是**当前**账号那一桶
 * writeCourseProgressMap()    写的也是**当前**账号那一桶
 * setAllCourses(...)          贴到屏幕上
 * ```
 *
 * 也就是说：**A 的服务端进度会被合进 B 的本机桶、并显示在 B 的屏幕上**。
 *
 * 这里直接挂真的 `App`，只替掉它启动时会碰的那几个服务；账号切换用
 * `setScopedIdentity` 模拟（App 自己换人时走的就是这一步 —— 见 App 里那个
 * `useLayoutEffect`），这样跑的是 App 真实的那段 effect，不是同款小模型。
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
/* 契约是 ApiResult：回数组会让 App 把 newsItems 设成 undefined，Dashboard 直接炸。 */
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
import {
  setScopedIdentity, getScopedIdentity,
} from '../../services/scopedLocalStore';
import { readCourseProgress, saveCourseProgress } from '../../services/courseProgressStore';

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

beforeEach(() => {
  localStorage.clear();
  /* App 从这个键读当前登录用户（没有就整屏是 AuthView，启动 effect 照样跑）。 */
  localStorage.setItem('amas_current_user', JSON.stringify({ id: 'userA', name: '甲', role: 'student' }));
  setScopedIdentity('userA');
  /* listCourses 现在带失败原因回来（ApiResult）——界面要据此说清「这是不是学院目录」。
     夹具跟着改成 { ok: true, data: [...] }：**契约变了，不是把断言放松**。 */
  listCoursesMock.mockReset();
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

describe('启动请求还在飞的时候换了账号', () => {
  it('★ 甲的服务端进度不许写进乙的本机桶', async () => {
    /* C-018：listMyProgress 现在带原因返回，resolver 收的是 ApiResult 形状 */
    let releaseProgress: (v: { ok: true; data: Record<string, { progress: number; completedLessons: number }> }) => void = () => {};
    listCoursesMock.mockResolvedValue({ ok: true, data: [COURSE] });
    listMyProgressMock.mockImplementation(() => new Promise(res => { releaseProgress = res; }));

    await mountApp();                       // 甲登录，启动请求在飞

    setScopedIdentity('userB');             // 换成乙（App 换人时走的就是这一步）
    await act(async () => {
      releaseProgress({ ok: true, data: { c_1cor: { progress: 70, completedLessons: 7 } } });   // 甲的进度回来了
    });
    await settle();

    expect(getScopedIdentity()).toBe('userB');
    expect(readCourseProgress(), '乙的桶里不能出现甲的进度').toEqual({});
  });

  it('★ 换回甲之后，甲自己那份该在还是在（没被这次交错弄丢）', async () => {
    setScopedIdentity('userA');
    saveCourseProgress('c_1cor', 30, 3);    // 甲本机原有的

    /* C-018：listMyProgress 现在带原因返回，resolver 收的是 ApiResult 形状 */
    let releaseProgress: (v: { ok: true; data: Record<string, { progress: number; completedLessons: number }> }) => void = () => {};
    listCoursesMock.mockResolvedValue({ ok: true, data: [COURSE] });
    listMyProgressMock.mockImplementation(() => new Promise(res => { releaseProgress = res; }));
    await mountApp();

    setScopedIdentity('userB');
    await act(async () => { releaseProgress({ ok: true, data: { c_1cor: { progress: 70, completedLessons: 7 } } }); });
    await settle();

    setScopedIdentity('userA');
    expect(readCourseProgress().c_1cor, '甲原来那份不该被动').toMatchObject({ progress: 30, completedLessons: 3 });
  });

  it('★ 全程没换人：服务端那份照常合进来并落盘', async () => {
    listCoursesMock.mockResolvedValue({ ok: true, data: [COURSE] });
    /* C-018：listMyProgress 改为带原因返回 */
    listMyProgressMock.mockResolvedValue({ ok: true, data: { c_1cor: { progress: 70, completedLessons: 7 } } });
    await mountApp();
    expect(readCourseProgress().c_1cor).toMatchObject({ progress: 70, completedLessons: 7 });
  });

  it('★ 登出（身份变 null）时回来：不写任何桶', async () => {
    /* C-018：listMyProgress 现在带原因返回，resolver 收的是 ApiResult 形状 */
    let releaseProgress: (v: { ok: true; data: Record<string, { progress: number; completedLessons: number }> }) => void = () => {};
    listCoursesMock.mockResolvedValue({ ok: true, data: [COURSE] });
    listMyProgressMock.mockImplementation(() => new Promise(res => { releaseProgress = res; }));
    await mountApp();

    setScopedIdentity(null);
    await act(async () => { releaseProgress({ ok: true, data: { c_1cor: { progress: 70, completedLessons: 7 } } }); });
    await settle();

    setScopedIdentity('userA');
    expect(readCourseProgress(), '登出期间回来的响应不该落到任何人名下').toEqual({});
  });
});
