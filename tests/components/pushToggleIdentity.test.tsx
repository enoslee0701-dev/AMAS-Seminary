import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { setScopedIdentity } from '../../services/scopedLocalStore';

/* 推送这一层全部替身：不注册真实设备、不连后端、不碰系统权限。 */
const requestPermissionMock = vi.fn();
const registerWithBackendMock = vi.fn();
const unregisterMock = vi.fn();
vi.mock('../../services/pushService', () => ({
  isSupported: async () => true,
  requestPermission: (...a: unknown[]) => requestPermissionMock(...a),
  registerWithBackend: (...a: unknown[]) => registerWithBackendMock(...a),
  unregister: (...a: unknown[]) => unregisterMock(...a),
  listenForIncoming: () => () => {},
}));
vi.mock('../../services/libraryService', () => ({ listFavorites: async () => [] }));

import ProfileView from '../../components/ProfileView';

/**
 * 「推送通知」这个开关是**谁的**。
 *
 * 开关状态存在不带账号的 `amas_push_enabled` 上，可注册本身是按人做的 ——
 * `registerWithBackend()` 走 fetchAuthed，设备令牌绑在**当时登录的那个账号**上
 * （POST /api/push/register）。于是同一台设备：
 *
 * ```
 * 甲开了推送 → 乙登录 → 开关显示「已开」，而乙的账号从没注册过
 *                        界面等于替乙保证「会收到通知」
 * 甲关掉     → 乙那边也跟着显示「已关」
 * ```
 *
 * 隐私开关那一栏已经按身份分桶了（换个人不该继承上一个人的选择），这个漏了。
 *
 * 处置：开关状态按账号存。旧的全局值归属不明 —— 挪进隔离位留底、不判给任何人，
 * 界面回到「未开启」（保守：不替任何账号声称会收到通知），想要就再打开一次。
 */

const user = { id: 'u1', name: '测试用户', avatar: '', degree: 'M.Div', studentId: '1', role: 'student' };

let host: HTMLDivElement;
let root: Root;
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ProfileView user={user} favoriteCourseIds={[]} onLogout={() => {}} onNavigate={() => {}} />);
  });
  await settle();
  await openSettings();          // 推送开关在设置面板里，先打开它
};
/** 顶上那个齿轮。 */
const openSettings = async () => {
  const gear = [...document.querySelectorAll('button')]
    .find(b => b.getAttribute('aria-label') === '设置');
  if (!gear) throw new Error('找不到设置入口');
  await act(async () => { gear.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
/** 推送那一行的开关（aria-pressed 说明它是开还是关）。 */
const pushSwitch = () =>
  [...document.querySelectorAll('[aria-pressed]')]
    .find(el => (el.getAttribute('aria-label') || '').includes('推送')) as HTMLElement | undefined;

beforeEach(() => {
  localStorage.clear();
  setScopedIdentity(null);
  requestPermissionMock.mockResolvedValue('granted');
  registerWithBackendMock.mockResolvedValue(true);
  unregisterMock.mockResolvedValue(undefined);
});
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  document.body.innerHTML = '';
  localStorage.clear();
  setScopedIdentity(null);
});

describe('推送开关要跟着账号走', () => {
  it('★ 甲开过，乙登录时不该显示成已开', async () => {
    setScopedIdentity('userA');
    await mount();
    const sw = pushSwitch();
    expect(sw, '找不到推送开关').toBeTruthy();
    await act(async () => { sw!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(pushSwitch()!.getAttribute('aria-pressed')).toBe('true');
    act(() => root.unmount());
    host.remove();

    setScopedIdentity('userB');
    await mount();
    expect(pushSwitch()!.getAttribute('aria-pressed'), '乙的账号从没注册过推送').toBe('false');
  });

  it('★ 旧的全局值不判给当前账号，原字节留底', async () => {
    localStorage.setItem('amas_push_enabled', '1');
    setScopedIdentity('userA');
    await mount();
    expect(pushSwitch()!.getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('amas_push_enabled:unclaimed:v1'), '旧值要留底').toBe('1');
  });
});
