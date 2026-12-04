import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * **走真实的登录 / 退出 UI** 看账号切换之后，目录与进度到底重不重新加载。
 *
 * 上一包（7581fbb）只保证了「甲的迟到响应不落到乙头上」。但那还不算完整切换：
 * App 的启动 effect 依赖数组是 `[]` —— **一辈子只跑一次**。于是
 *
 * ```
 * 甲登录（App 挂载，启动 effect 跑）→ 退出 → 乙登录（同一个 App 实例，没有重挂）
 *   乙的服务端进度：从来没去取过
 *   乙在别的设备上学到的进度：这台设备上永远看不到，除非把 App 整个重开
 * ```
 *
 * 这里不再用 setScopedIdentity 模拟，而是**点真实的退出按钮、填真实的登录表单**，
 * 让 App 自己走 handleLogout / handleLogin，再看它有没有为新账号重新加载。
 *
 * 服务层全部替身：不连后端、不碰真实账号、不发真实请求。真机 NOT_RUN。
 */

const listCoursesMock = vi.fn();
const listMyProgressMock = vi.fn();
const apiLoginMock = vi.fn();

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
  login: (...a: unknown[]) => apiLoginMock(...a),
  register: async () => { throw new Error('not used'); },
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
import { setScopedIdentity } from '../../services/scopedLocalStore';
import { saveCourseProgress } from '../../services/courseProgressStore';

const COURSE = {
  id: 'c_1cor', title: '哥林多前书', instructor: '某老师', category: '圣经研究',
  level: '学士', thumbnail: '', totalLessons: 10, progress: 0, completedLessons: 0,
};

let host: HTMLDivElement;
let root: Root;
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const text = () => document.body.textContent ?? '';

const byAria = (label: string) =>
  [...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || '') === label);

const mountApp = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<App />); });
  await settle();
  /* 先过启动屏（真实入口就是这颗按钮）。 */
  const enter = byAria('进入首页');
  if (enter) await click(enter);
  await settle();
};

const click = async (el: Element | null | undefined) => {
  if (!el) throw new Error('找不到要点的东西');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const btn = (re: RegExp) =>
  [...document.querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()));
const setInput = (el: HTMLInputElement | null | undefined, v: string) => {
  if (!el) throw new Error('找不到输入框');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

/** 走真实的退出：底栏 Profile → 齿轮 → 退出登录。 */
const logoutThroughUi = async () => {
  /* 底栏那几个是**文字**按钮（Home / Courses / Community / Library / Profile），
     没有 aria-label —— 按文字找。 */
  await click(btn(/^Profile$/));
  /* ProfileView 是懒加载的，等它真的到位。 */
  for (let i = 0; i < 40 && !byAria('设置'); i += 1) {
    await act(async () => { await new Promise(r => setTimeout(r, 5)); });
  }
  await click(byAria('设置'));
  await click(btn(/^退出登录$/));
};

/** 走真实的登录表单。 */
const loginThroughUi = async (user: { id: string; name: string }) => {
  apiLoginMock.mockResolvedValue({ id: user.id, name: user.name, email: 'b@example.invalid', role: 'student' });
  /* AuthView 默认停在「注册」那一屏 —— 先切到登录（那颗按钮不是 submit）。 */
  const toLogin = [...document.querySelectorAll('button')]
    .find(b => b.getAttribute('type') !== 'submit' && /^(Sign In|登录)$/.test((b.textContent || '').trim()));
  if (toLogin) await click(toLogin);
  const inputs = [...document.querySelectorAll('input')] as HTMLInputElement[];
  const email = inputs.find(i => i.type === 'email') ?? inputs[0];
  const pw = inputs.find(i => i.type === 'password') ?? inputs[1];
  setInput(email, 'b@example.invalid');
  setInput(pw, 'password123');
  const form = email.closest('form');
  await act(async () => { form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await settle();
  /* 登录真的发生了才有意义 —— 没发生就是夹具问题，早点炸出来，别假绿。 */
  if (apiLoginMock.mock.calls.length === 0) {
    throw new Error(`登录表单没走通：按钮/输入框选择器不对？ 当前文本：${text().slice(0, 80)}`);
  }
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('amas_current_user', JSON.stringify({ id: 'userA', name: '甲', role: 'student' }));
  setScopedIdentity('userA');
  /* listCourses 现在带失败原因回来（ApiResult）——界面要据此说清「这是不是学院目录」。
     夹具跟着改成 { ok: true, data: [...] }：**契约变了，不是把断言放松**。 */
  listCoursesMock.mockReset().mockResolvedValue({ ok: true, data: [COURSE] });
  listMyProgressMock.mockReset().mockResolvedValue({ ok: true, data: {} });   // C-018：带原因返回
  apiLoginMock.mockReset();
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

describe('真实退出 / 登录之后，新账号要自己重新加载', () => {
  it('★ 乙登录后 App 会重新加载目录与进度（不是一辈子只跑一次）', async () => {
    /* 用 listCourses 计数：**只有 App 的启动 effect 调它**。
       listMyProgress 不行 —— ProfileView 自己也会调一次（退出要经过「我的」那一屏），
       拿它计数会把别人的调用算成 App 重新加载了，那是假绿。 */
    await mountApp();
    expect(listCoursesMock).toHaveBeenCalledTimes(1);          // 甲那次

    await logoutThroughUi();
    await loginThroughUi({ id: 'userB', name: '乙' });
    await settle();

    expect(listCoursesMock.mock.calls.length, '乙登录后 App 没有重新加载').toBeGreaterThan(1);
  });

  it('★ 退出之后，屏幕上不留甲的进度', async () => {
    setScopedIdentity('userA');
    saveCourseProgress('c_1cor', 80, 8);
    await mountApp();
    await settle();

    await logoutThroughUi();
    /* 退出之后是登录屏；再登录乙 —— 屏幕上任何地方都不该出现甲的 80%。
       （登录后可能又回到启动屏，先过掉它再看。） */
    await loginThroughUi({ id: 'userB', name: '乙' });
    const enter = byAria('进入首页');
    if (enter) await click(enter);
    await settle();
    expect(text(), '甲的进度不能留在乙的屏幕上').not.toContain('80%');
  });

  it('★ 乙自己在别的设备上的进度，登录后取得回来', async () => {
    await mountApp();
    listMyProgressMock.mockResolvedValue({ ok: true, data: { c_1cor: { progress: 45, completedLessons: 4 } } });

    await logoutThroughUi();
    await loginThroughUi({ id: 'userB', name: '乙' });
    await settle();

    const { readCourseProgress } = await import('../../services/courseProgressStore');
    expect(readCourseProgress().c_1cor, '乙的服务端进度该落到乙自己桶里').toMatchObject({
      progress: 45, completedLessons: 4,
    });
  });
});
