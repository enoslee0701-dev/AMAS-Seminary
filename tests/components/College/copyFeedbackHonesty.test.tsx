import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 「支持学校」那一页的三颗**复制**按钮：**复制失败也说「已复制」**。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「主要模块 · 神学院（招生、课程路径、FAQ、学科介绍）」
 * 入口   底部导航「我的」或首页 →「了解学校」→「支持学校」
 *        页面里三处可复制：联系方式各行、负责人邮箱、奉献账号
 * ```
 *
 * ## 实现现状
 *
 * ```tsx
 * onClick={() => { navigator.clipboard.writeText(value); alert(`已复制: ${value}`) }}
 * ```
 *
 * `navigator.clipboard.writeText` 返回的是 **Promise**，而这里：
 *
 * ```
 * 不等结果   写入被拒（没有权限 / 非安全上下文 / WebView 不给）时，
 *            那句「已复制」照样弹 —— 用户以为账号已经在剪贴板里，
 *            粘到转账单上的却是上一次复制的东西
 * 没有这个 API  某些 WebView 里 navigator.clipboard 根本是 undefined，
 *            这一行会当场抛错：按钮点了毫无反应，连提示都没有
 * ```
 *
 * 奉献账号那一颗尤其要紧 —— 那是要粘进转账表单的数字。
 *
 * 纯组件测试：剪贴板与 alert 都是替身，不连任何服务。
 */

import { SupportSchoolView } from '../../../components/College/HistorySection';
import QuestionAnswerView from '../../../components/College/QuestionAnswerView';

let host: HTMLDivElement;
let root: Root;
let alerts: string[];
let realClipboard: unknown;

const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<SupportSchoolView onBack={() => {}} />); });
  await settle();
};
/** 奉献账号旁边那颗复制键（页面里最靠后的那几颗之一）。 */
const copyButtons = () => [...host.querySelectorAll('button')]
  .filter(b => b.querySelector('svg') && !(b.textContent || '').trim());
const clickCopyNear = async (needle: string) => {
  const row = [...host.querySelectorAll('div')]
    .filter(d => (d.textContent || '').includes(needle) && d.querySelector('button'))
    .pop();
  const b = row?.querySelector('button');
  if (!b) throw new Error(`找不到「${needle}」旁边的复制键`);
  await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

const setClipboard = (impl: unknown) => {
  Object.defineProperty(navigator, 'clipboard', { value: impl, configurable: true, writable: true });
};

beforeEach(() => {
  alerts = [];
  realClipboard = (navigator as unknown as { clipboard: unknown }).clipboard;
  vi.stubGlobal('alert', (m: string) => { alerts.push(String(m)); });
});
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  document.body.innerHTML = '';
  setClipboard(realClipboard);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('常见问答 · 「联系教务处」复制邮箱', () => {
  const mountQA = async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(<QuestionAnswerView onBack={() => {}} />); });
    await settle();
  };
  const contactBtn = () => [...host.querySelectorAll('button')]
    .find(b => (b.textContent || '').trim() === '联系教务处') || null;

  it('★ 复制不成时不许说「邮箱已复制」', async () => {
    setClipboard({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
    await mountQA();
    const b = contactBtn();
    expect(b, '找不到「联系教务处」').not.toBeNull();
    await act(async () => { b!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();

    expect(alerts.length, '点了却一句话都没有').toBeGreaterThan(0);
    expect(alerts.join(' ')).not.toMatch(/邮箱已复制/);
    expect(alerts.join(' '), '至少要把邮箱摆出来让人手抄').toContain('admin@amas.hk');
  });

  it('☐ 复制成功才说已复制（护栏）', async () => {
    const written: string[] = [];
    setClipboard({ writeText: async (v: string) => { written.push(v); } });
    await mountQA();
    await act(async () => { contactBtn()!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();

    expect(written).toEqual(['admin@amas.hk']);
    expect(alerts.join(' ')).toMatch(/邮箱已复制/);
  });
});

describe('支持学校 · 复制按钮', () => {
  it('★ 剪贴板拒绝时不许说「已复制」', async () => {
    setClipboard({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
    await mount();

    await clickCopyNear('8485 3907 8838');

    expect(alerts.length, '点了却一句话都没有').toBeGreaterThan(0);
    expect(alerts.join(' '), '没复制成却说已复制').not.toMatch(/已复制/);
    expect(alerts.join(' '), '要说清没成，并给一条自己能走的路').toMatch(/没能复制|手动/);
  });

  it('★ 这台设备根本没有剪贴板 API：也要说，不许点了没反应', async () => {
    setClipboard(undefined);
    await mount();

    await clickCopyNear('8485 3907 8838');

    expect(alerts.length, '按钮点了毫无反应').toBeGreaterThan(0);
    expect(alerts.join(' ')).not.toMatch(/已复制/);
  });

  it('☐ 真复制成功时才说「已复制」，并且确实写进去了（护栏）', async () => {
    const written: string[] = [];
    setClipboard({ writeText: (v: string) => { written.push(v); return Promise.resolve(); } });
    await mount();

    await clickCopyNear('8485 3907 8838');

    /* 页面上账号出现两处（联系方式那行带空格、奉献卡片那行不带），
       这里只要求「点哪一处就真写哪一处」，不钉死具体格式。 */
    expect(written.join('|'), '没真往剪贴板里写').toContain('8485');
    expect(alerts.join(' ')).toMatch(/已复制/);
  });
});
