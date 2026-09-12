import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 头像上传失败时界面说什么。
 *
 * ## 缺口
 *
 * `uploadImage` 失败时返回 null，`ProfileView` 直接「fall through to data-URI
 * fallback」—— **一个字都不说**。用户看到头像换上了，以为存好了；实际上那只是
 * 一段本机 data URI，换台设备就没有。
 *
 * 而且 null 把三件事压成了一件：请求没发出去 / 服务端明确拒绝 / **可能已经传上去
 * 了但响应丢了**。最后一种下说「没有上传」是没有依据的断言（同 9427/4d01 的判据，
 * 见 services/writeOutcome.ts）。
 *
 * 本机 fixture，不连后端、不碰真实文件系统。
 */

const uploadImageMock = vi.fn();
/** 受控延迟：把这次上传挂住，想让它什么时候回来就什么时候回来。 */
let releaseUpload: ((v: unknown) => void) | null = null;
const holdUpload = () => {
  uploadImageMock.mockImplementationOnce(() => new Promise(res => { releaseUpload = res as (v: unknown) => void; }));
};
vi.mock('../../services/imageUploadService', async () => {
  const actual = await vi.importActual<typeof import('../../services/imageUploadService')>(
    '../../services/imageUploadService');
  return {
    ...actual,
    isBackendConfigured: () => true,   // ProfileView 以别名 isImageBackendConfigured 引它
    uploadImage: (...a: unknown[]) => uploadImageMock(...a),
  };
});

import ProfileView from '../../components/ProfileView';

const USER = {
  id: 'u1', name: '张神学生', avatar: '', degree: 'M.Div',
  studentId: '20230045', bio: '愿为主奔跑。', role: 'student',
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
/**
 * 等到条件成立。失败路径上还要等 FileReader —— 那是宏任务，
 * 光刷微任务抓不到（会停在「上传中…」）。按条件等，不按次数猜。
 */
const waitFor = async (cond: () => boolean, tries = 50): Promise<boolean> => {
  for (let i = 0; i < tries; i++) {
    if (cond()) return true;
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  }
  return cond();
};
const buttons = () => [...document.querySelectorAll('button')];
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const text = () => document.body.textContent ?? '';
const fail = (reason: string, status?: number) => ({ ok: false, reason, status });

const openEdit = async () => {
  await click(buttons().find(b => (b.getAttribute('aria-label') || '') === '编辑资料'));
};
const closeEdit = async () => {
  await click(buttons().find(b => (b.getAttribute('aria-label') || '') === '关闭'));
};
/** 当前编辑弹窗里预览的那张头像的 src。 */
const previewSrc = () =>
  (document.querySelector('img[alt="avatar preview"]') as HTMLImageElement | null)?.getAttribute('src') ?? '__NONE__';
/** 只塞文件，不负责开弹窗。 */
const putFile = async (name = 'me.png') => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement | null;
  if (!input) throw new Error('找不到头像的文件输入');
  const file = new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
};

/** 打开编辑资料弹窗，并把一张图塞进头像的 file input。 */
const pickAvatar = async () => {
  await click(buttons().find(b => (b.getAttribute('aria-label') || '') === '编辑资料'));
  const input = document.querySelector('input[type="file"]') as HTMLInputElement | null;
  if (!input) throw new Error('没打开编辑资料弹窗 / 找不到头像的文件输入');
  const file = new File([new Uint8Array([1, 2, 3])], 'me.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await waitFor(() => !text().includes('上传中'));
};

beforeEach(() => {
  vi.clearAllMocks();
  uploadImageMock.mockResolvedValue({ ok: true, data: { id: 'img-1', url: '/api/images/img-1' } });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('头像上传失败 · 不许不声不响', () => {
  it('★ 服务端明确拒绝（403）：说清没传上去，头像只在本机', async () => {
    uploadImageMock.mockResolvedValue(fail('forbidden', 403));
    await mount();
    await pickAvatar();
    expect(uploadImageMock).toHaveBeenCalled();
    expect(text()).toContain('没有这项操作的权限');
    expect(text()).toContain('只在这台设备上');
  });

  it('★ 网络异常：不许断言「没传上去」，要说结果不确定', async () => {
    uploadImageMock.mockResolvedValue(fail('network'));
    await mount();
    await pickAvatar();
    expect(text()).toContain('还不确定');
    expect(text()).not.toContain('只在这台设备上，别人看不到');
  });

  it('★ 2xx 但响应读不出来：同样算结果不明', async () => {
    uploadImageMock.mockResolvedValue(fail('server-error', 200));
    await mount();
    await pickAvatar();
    expect(text()).toContain('还不确定');
  });

  it('★ 成功时不留任何提示', async () => {
    await mount();
    await pickAvatar();
    expect(text()).not.toContain('还不确定');
    expect(text()).not.toContain('只在这台设备上');
  });
});

describe('迟到的上传结果不许改写已经离开的那一屏', () => {
  /**
   * 头像这一格是**单槽**的：一次只有一张。上传是异步的，而
   * `handleAvatarPick` 回来之后**无条件** `setEditForm({...prev, avatar})`。
   *
   * 于是：选了图 → 上传还挂着 → 用户点「关闭」离开编辑弹窗 → 上传这才回来
   * → 头像照样被写进表单。再打开编辑资料，看到的是一张自己已经放弃的图。
   *
   * 关掉弹窗**也不会**把表单还原，所以「取消」这两个字当时并不算数。
   */

  it('★ 上传挂着时关掉弹窗：回来的结果不许再写进表单', async () => {
    holdUpload();
    await mount();
    await openEdit();
    const before = previewSrc();
    await putFile();
    await closeEdit();                       // 用户离开了这一屏

    await act(async () => { releaseUpload?.({ ok: true, data: { id: 'img-9', url: '/api/images/img-9' } }); });
    await settle();

    await openEdit();
    expect(previewSrc()).toBe(before);       // 还是原来那张，不是那张被放弃的
  });

  it('★ 关掉弹窗就是取消：已经换好的那张也要还原', async () => {
    await mount();
    await openEdit();
    const before = previewSrc();
    await putFile();                          // 这次上传很快，头像已经换了
    await settle();
    expect(previewSrc()).not.toBe(before);

    await closeEdit();
    await openEdit();
    expect(previewSrc(), '「关闭」应当等于取消，不该把没保存的改动留下').toBe(before);
  });

  it('★ 连着选两张：先发的那张回来晚了也不许盖住后选的', async () => {
    /* 说明：当前界面上那颗换头像的按钮在上传期间是 disabled 的，所以这条路
       用户点不出来。这里是防守性验证 —— 按钮的 disabled 是界面上的约定，
       不该成为数据正确性的唯一依靠。 */
    holdUpload();
    await mount();
    await openEdit();
    await putFile('A.png');                   // A 挂住
    uploadImageMock.mockResolvedValue({ ok: true, data: { id: 'B', url: '/api/images/B' } });
    await putFile('B.png');                   // B 立刻回来
    await settle();
    expect(previewSrc()).toBe('/api/images/B');

    await act(async () => { releaseUpload?.({ ok: true, data: { id: 'A', url: '/api/images/A' } }); });
    await settle();
    expect(previewSrc(), '后选的 B 不该被先发的 A 盖掉').toBe('/api/images/B');
  });
});
