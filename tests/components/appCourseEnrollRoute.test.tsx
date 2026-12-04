import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 真实 App：学位课程的「申请学习」→「去填入学申请表」到底有没有把人送到那张表。
 *
 * 组件层（tests/components/courseEnrollHonesty.test.tsx）验的是弹窗不再假装报名、
 * 也不再去改公共目录。这里验的是**那条去处真的通** —— App 传下去的
 * `handleOpenCollegeItem('入学申请表')` 里那个字符串必须和 CollegeView 里
 * `selectedItem === '入学申请表'` 对得上，写错一个字就是个死按钮。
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

const MASTER = {
  id: 'm1', title: '系统神学 I', instructor: '陈教授', category: '神学与思想',
  level: 'M.Div', thumbnail: '', totalLessons: 16, progress: 0, completedLessons: 0,
};

let host: HTMLDivElement;
let root: Root;
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const waitFor = async (ok: () => boolean, msg: string | (() => string)) => {
  /* 等待预算给足：CollegeView / CoursesView 都是 React.lazy，
     整批跑（多文件并行）时解析比单跑慢，60 个 tick 会停在「加载中…」——
     那是**探针**的预算问题，不是产品问题。 */
  for (let i = 0; i < 300; i += 1) {
    if (ok()) return;
    await act(async () => { await new Promise(r => setTimeout(r, 1)); });
  }
  throw new Error(typeof msg === 'function' ? msg() : msg);
};
const btn = (re: RegExp) => [...document.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;
const click = async (el: Element | null, what: string) => {
  if (!el) throw new Error(`找不到「${what}」`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('amas_current_user', JSON.stringify({ id: 'userA', name: '甲', role: 'student' }));
  setScopedIdentity('userA');
  listCoursesMock.mockReset().mockResolvedValue({ ok: true, data: [MASTER] });
  listMyProgressMock.mockReset().mockResolvedValue({ ok: true, data: {} });   // C-018：带原因返回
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

describe('真实 App：学位课程「申请学习」的去处要真的通', () => {
  it('★ 点「去填入学申请表」之后，人真的到了入学申请表那一页', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(<App />); });
    await settle();

    await click(btn(/差遣我/), '开屏页');
    await click([...document.querySelectorAll('button')]
      .find(b => ['课程', 'Courses'].includes((b.textContent || '').trim())) || null, '底部导航「课程」');
    await waitFor(() => document.querySelector('[data-testid="courses-view"]') !== null, '课程页没挂上来');
    await waitFor(() => btn(/申请学习/) !== null, '硕士课程卡上没有「申请学习」');

    await click(btn(/申请学习/), '申请学习');
    expect(document.body.textContent || '').toContain('这门课需要报名入学');

    await click(btn(/去填入学申请表/), '去填入学申请表');
    /* 认这张表**自己的**东西，不只认标题：那个提交键的措辞是这张表特有的
       （「填好了，看怎么送到学院」—— 它送不到学院，第三十八/三十九包定的调子）。 */
    await waitFor(() => btn(/填好了，看怎么送到学院/) !== null,
      () => '点了「去填入学申请表」却没到那张表；当前屏：' + (document.body.textContent || '').slice(0, 120));
    expect(document.body.textContent || '').toContain('入学申请表');
  });
});
