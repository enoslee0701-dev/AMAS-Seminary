// @vitest-environment happy-dom
/**
 * 登录页不许把不存在的事说成已经发生（方案 三-1、三-2 · S0-07）。
 *
 * 改之前：
 *   1. 正式安装包里有一颗「管理员快捷入口」，任何人点一下就以管理员身份进入。
 *   2. 「教授资格申请」填完直接显示「申请已提交，3-5 个工作日内审核」——
 *      代码里只有 setProfApplied(true)，一个字节都没发出去。
 *   3. 注册时自选的学位（默认「神学学士」）会当成这个人的学位写进资料；
 *      服务器没给学位的老账号一律显示成 M.Div。
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import i18n from 'i18next';

const flags = vi.hoisted(() => ({ adminShortcut: false }));
vi.mock('../../../services/features', () => ({
  features: {
    chat: false, samples: false, aiPastor: false, languageSwitch: false,
    get adminShortcut() { return flags.adminShortcut; },
  },
}));
const registerMock = vi.hoisted(() => vi.fn());
const loginMock = vi.hoisted(() => vi.fn());
vi.mock('../../../services/authService', async (orig) => ({
  ...(await orig<typeof import('../../../services/authService')>()),
  register: registerMock,
  login: loginMock,
}));

import AuthView from '../../../components/AuthView';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onLogin = vi.fn();
const text = () => (host.textContent || '').replace(/\s+/g, '');
const button = (re: RegExp) =>
  [...host.querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()));
const click = async (el?: Element | null) => {
  if (!el) throw new Error('找不到要点的元素');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
const fill = async (sel: string, value: string) => {
  const el = host.querySelector(sel) as HTMLInputElement | null;
  if (!el) throw new Error(`找不到输入框 ${sel}`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};
const submit = async () => {
  await act(async () => {
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 0));
  });
};
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<AuthView onLogin={onLogin} />); });
};

beforeEach(async () => {
  flags.adminShortcut = false;
  onLogin.mockReset(); registerMock.mockReset(); loginMock.mockReset();
  await i18n.changeLanguage('zh-CN');
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('登录页', () => {
  it('★ 正式版没有管理员快捷入口', async () => {
    await mount();
    expect(text()).not.toContain('管理员');
  });

  it('开发时仍然可以用快捷入口进管理界面', async () => {
    flags.adminShortcut = true;
    await mount();
    await click(button(/管理员/));
    expect(onLogin).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin' }));
  });

  it('★ 不再假装收下教授资格申请', async () => {
    await mount();
    await click(button(/^注册|快速注册/));
    const apply = button(/教授/);
    if (apply) await click(apply);
    if (button(/提交教授资格申请/)) await submit();
    expect(text()).not.toMatch(/申请已提交|3-5个工作日/);
    expect(button(/提交教授资格申请/)).toBeUndefined();
  });

  it('★ 注册成功后不会凭空带上学位', async () => {
    registerMock.mockResolvedValue({ id: 'u1', name: '林安', email: 'a@example.test', role: 'student' });
    await mount();
    await click(button(/^注册|快速注册/));
    await fill('input[autocomplete="name"]', '林安');
    await fill('input[type="email"]', 'a@example.test');
    await fill('input[type="password"]', 'abcd1234');
    const consent = host.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    if (consent) await click(consent);
    await submit();
    expect(onLogin).toHaveBeenCalledTimes(1);
    expect(onLogin.mock.calls[0][0].degree).toBeUndefined();
  });

  it('★ 没有确认资料说明就不注册；登录不受影响', async () => {
    registerMock.mockResolvedValue({ id: 'u1', name: '林安', email: 'a@example.test', role: 'student' });
    await mount();
    await click(button(/^注册|快速注册/));
    await fill('input[autocomplete="name"]', '林安');
    await fill('input[type="email"]', 'a@example.test');
    await fill('input[type="password"]', 'abcd1234');
    await submit();
    expect(registerMock).not.toHaveBeenCalled();
    expect(text()).toContain('再勾选确认');
  });

  it('★ 登录后服务器没给学位，也不会写成 M.Div', async () => {
    loginMock.mockResolvedValue({ id: 'u1', name: '林安', email: 'a@example.test', role: 'student' });
    await mount();
    await click(button(/登录账号|^登录$/));
    await fill('input[type="email"]', 'a@example.test');
    await fill('input[type="password"]', 'abcd1234');
    await submit();
    expect(onLogin).toHaveBeenCalledTimes(1);
    expect(onLogin.mock.calls[0][0].degree).toBeUndefined();
  });
});
