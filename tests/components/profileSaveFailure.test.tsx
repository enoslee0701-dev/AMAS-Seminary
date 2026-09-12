import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 资料保存的异步路径：失败怎么说、换了账号之后旧结果会不会打扰新账号。
 *
 * ## 缺口
 *
 * `handleSaveProfile` 乐观关窗后 `updateMe(...).catch(() => setPushToast('保存失败，仅本地生效'))`：
 *
 * ```
 * 一句话通吃      401 / 403 / 503 / 5xx / 请求没发出去 全是同一句
 * 「仅本地生效」  是**对服务端的断言** —— 网络断了 / 5xx 的时候它可能已经存下了
 * 迟到的提示      2 秒内换了账号，这句「保存失败」会弹给**新账号**的人看，
 *                 而他什么都没保存过
 * ```
 *
 * 判据沿用 services/writeOutcome.ts，与祷告室 / 校友圈 / 上传那几包同一套。
 *
 * 本机 fixture：authService 整块替掉，不连后端、不碰真实身份。
 */

const updateMeMock = vi.fn();
let currentUserId: string | null = 'u1';

vi.mock('../../services/authService', () => ({
  getAccessToken: () => (currentUserId ? `token-${currentUserId}` : null),
  getCurrentUser: () => (currentUserId ? { id: currentUserId } : null),
  updateMe: (...a: unknown[]) => updateMeMock(...a),
  changePassword: async () => ({}),
}));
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

/** updateMe 抛的是带 status 的 AuthApiError（见 services/authService）。 */
const httpError = (status: number) => {
  const e = new Error(`请求失败 (HTTP ${status}).`) as Error & { status: number };
  e.status = status;
  return e;
};

let host: HTMLDivElement;
let root: Root;

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ProfileView user={USER} favoriteCourseIds={[]} onLogout={() => {}} onNavigate={() => {}} />);
  });
  await settle();
};
const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
const buttons = () => [...document.querySelectorAll('button')];
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const text = () => document.body.textContent ?? '';

/** 打开编辑资料、改个名字、点保存。 */
const saveProfile = async () => {
  await click(buttons().find(b => (b.getAttribute('aria-label') || '') === '编辑资料'));
  const input = [...document.querySelectorAll('input')]
    .find(i => (i as HTMLInputElement).value === USER.name) as HTMLInputElement | undefined;
  if (input) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(input, '张神学生（改）'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  }
  await click(buttons().find(b => (b.textContent || '').trim() === '保存'));
};

beforeEach(() => {
  currentUserId = 'u1';
  vi.clearAllMocks();
  updateMeMock.mockResolvedValue({ id: 'u1' });
  try { localStorage.clear(); } catch { /* ignore */ }
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('保存资料失败 · 说准原因，别替服务端断言', () => {
  it('★ 403：说清是权限，不说成「仅本地生效」之外的别的', async () => {
    updateMeMock.mockRejectedValue(httpError(403));
    await mount();
    await saveProfile();
    expect(text()).toContain('没有这项操作的权限');
  });

  it('★ 503：不许断言「仅本地生效」—— 服务端可能已经存下了', async () => {
    updateMeMock.mockRejectedValue(httpError(503));
    await mount();
    await saveProfile();
    expect(text()).toContain('还不确定');
    expect(text()).not.toContain('仅本地生效');
  });

  it('★ 请求根本没发出去（没有 status）：才说得上连不上', async () => {
    updateMeMock.mockRejectedValue(new Error('Failed to fetch'));
    await mount();
    await saveProfile();
    expect(text()).toContain('连不上服务器');
  });

  it('★ 成功时不弹任何失败提示', async () => {
    await mount();
    await saveProfile();
    expect(text()).not.toContain('保存');
  });
});

describe('保存请求还在路上时换了账号', () => {
  it('★ 旧账号的失败提示不许弹给新账号的人', async () => {
    let reject: ((e: Error) => void) | null = null;
    updateMeMock.mockImplementationOnce(() => new Promise((_, rj) => { reject = rj; }));
    await mount();
    await saveProfile();

    currentUserId = 'u2';                      // 请求还在路上，换人了
    await act(async () => { reject?.(httpError(503)); });
    await settle();

    /* 旧文案（「保存失败，仅本地生效」）与新文案都不许出现 ——
       新账号的人什么都没保存过，不该收到任何保存结果的提示。 */
    expect(text()).not.toContain('保存失败');
    expect(text()).not.toContain('还不确定');
    expect(text()).not.toContain('保存资料');
  });
});
