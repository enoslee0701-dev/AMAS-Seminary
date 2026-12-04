import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { setScopedIdentity, readScoped } from '../../services/scopedLocalStore';

/* 推送这一层全部替身：不注册真实设备、不要系统权限、不连网络。 */
const requestPermissionMock = vi.fn();
const registerWithBackendMock = vi.fn();
const unregisterMock = vi.fn();
vi.mock('../../services/pushService', () => ({
  isSupported: async () => true,
  requestPermission: (...a: unknown[]) => requestPermissionMock(...a),
  registerWithBackend: (...a: unknown[]) => registerWithBackendMock(...a),
  unregister: (...a: unknown[]) => unregisterMock(...a),
  /* ⚠ 替身要给齐**用到的每个导出** —— 少了这个守卫，组件里那句判断会抛，
     看着像产品出错，其实是夹具的问题（这坑已经踩过三次）。 */
  unregisterFailed: (r: { ok?: boolean }) => r.ok !== true,
  listenForIncoming: () => () => {},
}));
vi.mock('../../services/libraryService', () => ({ listFavorites: async () => [] }));

import ProfileView from '../../components/ProfileView';

/**
 * 推送开关的**异步**行为（监督点名的三条真实风险）。
 *
 * 打开推送要等两个 await：系统权限、后端注册。这中间账号可能已经换了。
 *
 * ```
 * ① 迟到的回调  A 发起 → 等待中换成 B → 回调把「已开启」写进**当前**身份的桶
 *               = 把 A 的结果记到 B 头上（B 的账号从没注册过）
 * ② 存不下      writeScoped 写不成时若照样显示「已开启」，就是无凭据地声称
 *               已经记住了；重开 App 会回到上一次的状态，而用户不知道
 * ③ 关闭        unregister() 只移除本机监听，**没有**告诉服务端撤销令牌
 *               （backend 有 POST /api/push/unregister，但要带 token）。
 *               失败或做不到时不能说成「已经不会再收到通知」
 * ```
 *
 * 身份绑定沿用仓里既有的做法：发起时 `getScopedIdentity()` 记下，
 * 回调里带着它调 `writeScoped(..., owner)` —— 身份变了就放弃这次写入。
 */

const user = { id: 'u1', name: '测试用户', avatar: '', degree: 'M.Div', studentId: '1', role: 'student' };

let host: HTMLDivElement;
let root: Root;
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const openSettings = async () => {
  const gear = [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === '设置');
  if (!gear) throw new Error('找不到设置入口');
  await act(async () => { gear.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ProfileView user={user} favoriteCourseIds={[]} onLogout={() => {}} onNavigate={() => {}} />);
  });
  await settle();
  await openSettings();
};
const pushSwitch = () =>
  [...document.querySelectorAll('[aria-pressed]')]
    .find(el => (el.getAttribute('aria-label') || '').includes('推送')) as HTMLElement | undefined;
const clickPush = async () => {
  const sw = pushSwitch();
  if (!sw) throw new Error('找不到推送开关');
  await act(async () => { sw.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  setScopedIdentity('userA');
  requestPermissionMock.mockResolvedValue('granted');
  registerWithBackendMock.mockResolvedValue(true);
  unregisterMock.mockResolvedValue({ ok: true, local: { attempted: true, ok: true } });
});
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  document.body.innerHTML = '';
  localStorage.clear();
  setScopedIdentity(null);
});

describe('① 等待期间换了账号', () => {
  it('★ 迟到的回调不把 A 的结果写进 B', async () => {
    let releaseRegister: (v: boolean) => void = () => {};
    registerWithBackendMock.mockImplementation(() => new Promise<boolean>(res => { releaseRegister = res; }));

    await mount();
    await clickPush();                       // A 发起
    await settle();

    setScopedIdentity('userB');              // 等待中换了人
    await act(async () => { releaseRegister(true); });
    await settle();

    expect(readScoped('amas_push_enabled'), 'B 的桶里不该有 A 的结果').toBeNull();
    setScopedIdentity('userA');
    expect(readScoped('amas_push_enabled'), '身份已变，这次写入应当放弃').toBeNull();
  });

  it('★ 换了人之后不再把开关拨到「已开启」', async () => {
    let releaseRegister: (v: boolean) => void = () => {};
    registerWithBackendMock.mockImplementation(() => new Promise<boolean>(res => { releaseRegister = res; }));
    await mount();
    await clickPush();
    await settle();
    setScopedIdentity('userB');
    await act(async () => { releaseRegister(true); });
    await settle();
    expect(pushSwitch()!.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('② 存不下就别说存下了', () => {
  it('★ 写不进去时如实说一句', async () => {
    await mount();
    /* 直接改实例上的 setItem —— jsdom 里改 Storage.prototype 不一定拦得到。 */
    const realSet = window.localStorage.setItem.bind(window.localStorage);
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation((k: string, v: string) => {
      if (k.startsWith('amas_push_enabled')) throw new Error('quota');
      realSet(k, v);
    });
    try {
      await clickPush();
      await settle();
    } finally {
      spy.mockRestore();
    }
    expect(text()).toContain('没能存到这台设备上');
  });
});

describe('③ 关闭的说法要准确', () => {
  it('★ 撤销没做成时，不说「不会再收到通知」', async () => {
    registerWithBackendMock.mockResolvedValue(true);
    await mount();
    await clickPush();                       // 先打开
    await settle();
    expect(pushSwitch()!.getAttribute('aria-pressed')).toBe('true');

    unregisterMock.mockResolvedValue({ ok: false, reason: 'no-token', local: { attempted: true, ok: true } });
    await clickPush();                       // 再关掉
    await settle();
    expect(text()).toContain('学院那边的注册记录没有撤销');
    expect(text()).not.toContain('不会再收到通知');
    /* 监督在 5908dc4 上指出的：这句断言站不住 —— 移除 JS 监听不等于系统不再展示通知。 */
    expect(text()).not.toContain('这台设备已停止接收');
    expect(text(), '系统级通知归系统设置管，要提一句').toContain('系统设置');
  });

  it('★ 本机监听没移除成功，就照实说没移除', async () => {
    await mount();
    await clickPush();
    await settle();
    unregisterMock.mockResolvedValue({ ok: true, local: { attempted: true, ok: false } });
    await clickPush();
    await settle();
    expect(text()).toContain('没能移除');
    expect(text()).not.toContain('这台设备已停止接收');
  });

  it('★ 第一次请求已发出、之后换人被拦：说成「不确定」，不说「没发出去」', async () => {
    await mount();
    await clickPush();
    await settle();
    unregisterMock.mockResolvedValue({
      ok: false, reason: 'identity-changed-after-send', local: { attempted: true, ok: true },
    });
    await clickPush();
    await settle();
    expect(text()).toContain('已经发出去一次');
    expect(text()).toContain('不确定');
    expect(text(), '这一档不能说成没有发出去').not.toContain('这次撤销没有发出去');
  });

  it('★ 平台没探明：不说本机清理做过了，也不对服务端那份下结论', async () => {
    await mount();
    await clickPush();
    await settle();
    unregisterMock.mockResolvedValue({ ok: false, reason: 'platform-unknown', local: { attempted: false, ok: false } });
    await clickPush();
    await settle();
    expect(text()).toContain('没有去移除本机监听');
    expect(text()).toContain('无从判断');
  });

  it('★ 撤销成功就安静收场', async () => {
    await mount();
    await clickPush();
    await settle();
    unregisterMock.mockResolvedValue({ ok: true, local: { attempted: true, ok: true } });
    await clickPush();
    await settle();
    expect(text()).not.toContain('学院那边的注册记录没有撤销');
    expect(pushSwitch()!.getAttribute('aria-pressed')).toBe('false');
  });
});
