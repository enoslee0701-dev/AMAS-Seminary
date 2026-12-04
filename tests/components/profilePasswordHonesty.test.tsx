import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 「设置 → 修改密码」：**没有登录态时它什么都没做，却说「密码已更新」**。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「主要模块 · 我的」；设置面板里的「修改密码」
 * 入口   底部导航「我的」→ 右上角设置 → 修改密码 → 填三个框 → 保存
 * ```
 *
 * ## 实现现状
 *
 * ```ts
 * if (!getAccessToken()) {
 *   setPwSaved(true);                                  // ← 界面显示「密码已更新」
 *   setPwForm({ current: '', next: '', confirm: '' }); // ← 还把填好的清空
 *   return;                                            // ← 没有任何一处写过密码
 * }
 * ```
 *
 * 注释说这是「local-only（legacy mock-user path）」，可全仓**没有任何本机密码存储**
 * —— `changePassword` 是唯一改密码的路径，它要登录态。所以这一步是个
 * **纯空转**：不校验当前密码、不改任何地方，然后报成功。
 *
 * ARCHITECTURE_RULES：未实现的能力不得伪装存在。这里连「本地生效」都不成立。
 *
 * 服务层替身，不连后端、不碰真实账号、不改任何密码。
 */

const changePasswordMock = vi.fn();
let hasToken = true;

vi.mock('../../services/authService', () => ({
  getAccessToken: () => (hasToken ? 'token' : null),
  getCurrentUser: () => ({ id: 'u1' }),
  updateMe: async () => ({}),
  changePassword: (...a: unknown[]) => changePasswordMock(...a),
}));
vi.mock('../../services/friendsService', () => ({
  listFriends: async () => ({ ok: false, reason: 'not-configured' }),
}));
vi.mock('../../services/coursesService', () => ({ listMyProgress: async () => ({ ok: true, data: {} }) }));
vi.mock('../../services/libraryService', () => ({ listFavorites: async () => [] }));
vi.mock('../../services/imageUploadService', async () => {
  const actual = await vi.importActual<typeof import('../../services/imageUploadService')>(
    '../../services/imageUploadService');
  return { ...actual, isBackendConfigured: () => false };
});

import ProfileView from '../../components/ProfileView';

const USER = {
  id: 'u1', name: '张神学生', avatar: '', degree: 'M.Div',
  studentId: '20230045', bio: '愿为主奔跑。', role: 'student',
};

let host: HTMLDivElement;
let root: Root;
const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
const text = () => document.body.textContent ?? '';
const byLabel = (label: string) => document.querySelector(`[aria-label="${label}"]`);
const btn = (re: RegExp) => [...document.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;
const click = async (el: Element | null, what: string) => {
  if (!el) throw new Error(`找不到「${what}」`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const typeInto = async (label: string, value: string) => {
  const input = byLabel(label) as HTMLInputElement | null;
  if (!input) throw new Error(`找不到输入框「${label}」`);
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const valueOf = (label: string) => (byLabel(label) as HTMLInputElement | null)?.value ?? '';

/** 打开 设置 → 修改密码，填好三个框。 */
const openAndFill = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ProfileView user={USER} favoriteCourseIds={[]} onLogout={() => {}} onNavigate={() => {}} />);
  });
  await settle();
  await click(byLabel('设置'), '设置');
  await click(btn(/^修改密码$/), '修改密码');
  await typeInto('当前密码', 'old-password');
  await typeInto('新密码（至少 8 位）', 'new-password-1');
  await typeInto('确认新密码', 'new-password-1');
};
const save = () => click(btn(/^保存$|^保存中…$/), '保存');

beforeEach(() => { hasToken = true; changePasswordMock.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { if (root) act(() => root.unmount()); host?.remove(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('修改密码：没改成就别说「已更新」', () => {
  it('★ 没有登录态：不许说「密码已更新」，也不许把填好的清空', async () => {
    hasToken = false;
    await openAndFill();
    await save();

    expect(text(), '什么都没改，却说密码已更新').not.toContain('密码已更新');
    expect(text(), '要说清这次没改成、原因是什么').toMatch(/没有完成|没有配置后端地址/);
    expect(changePasswordMock, '没有登录态本来就不该发请求').not.toHaveBeenCalled();
    expect(valueOf('当前密码'), '没改成还把人填的清掉了').toBe('old-password');
  });

  it('☐ 有登录态、服务端说成功：这才说「密码已更新」并清空（护栏）', async () => {
    changePasswordMock.mockResolvedValue(true);
    await openAndFill();
    await save();

    expect(changePasswordMock).toHaveBeenCalledWith('old-password', 'new-password-1');
    expect(text()).toContain('密码已更新');
    expect(valueOf('当前密码')).toBe('');
  });

  it('☐ 当前密码不对：说当前密码不正确（护栏）', async () => {
    changePasswordMock.mockResolvedValue(false);
    await openAndFill();
    await save();

    expect(text()).toContain('当前密码不正确');
    expect(text()).not.toContain('密码已更新');
  });

  it('☐ 服务端出错：把错误说出来，不说成已更新（护栏）', async () => {
    changePasswordMock.mockRejectedValue(Object.assign(new Error('请求失败 (HTTP 503).'), { status: 503 }));
    await openAndFill();
    await save();

    expect(text()).not.toContain('密码已更新');
    expect(text()).toMatch(/503|失败/);
  });
});
