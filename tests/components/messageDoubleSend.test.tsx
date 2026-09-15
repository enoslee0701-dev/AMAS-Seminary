import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 消息发送重复点击 —— T-030。
 *
 * 两个真会发请求的发送入口：
 *
 * ```
 * AI 智能客服     AIServiceChat       → getSupportReply（智能模式下是一次 Gemini 调用）
 * 代祷发布        PrayerBottomSheet   → onSubmit → postPrayerShare（写后端）
 * ```
 *
 * 两处原来都只靠 state（`busy` / `sending`）防重：`if (busy) return; setBusy(true)`。
 * state 要等 React 重渲染之后闭包里才读得到新值 —— 两次激活只要落在同一次重渲染之前
 * （同一个任务里连着派发），第二次读到的仍是 false，请求就发了两次。
 * 实测修复前：分开的两次点击 → 1 次；同一任务里连点两次 → **2 次**。
 *
 * 改为同步的 in-flight ref 守卫，与重渲染时机无关。
 * 请求一律是 stub（永不返回或受测试控制），不连后端、不调模型。
 */

const replyMock = vi.fn();
vi.mock('../../services/aiSupportService', () => ({
  getSupportReply: (...a: unknown[]) => replyMock(...a),
  QUICK_QUESTIONS: ['如何报名入学？', '上课方式是怎样的？'],
  isSmartMode: () => true,
}));

import AIServiceChat from '../../components/AIServiceChat';
import PrayerBottomSheet from '../../components/VoiceRoom/PrayerBottomSheet';

let host: HTMLDivElement;
let root: Root;

const click = (el: Element | null | undefined) => {
  if (!el) throw new Error('找不到要点的元素');
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};
const enter = (el: Element) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const settle = async () => { await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); }); };
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
};

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('AI 智能客服：一条问题只发一次请求', () => {
  const mount = async () => {
    await act(async () => { root.render(<AIServiceChat onClose={() => {}} />); });
    const input = document.querySelector('input') as HTMLInputElement;
    await setValue(input, '学费是多少？');
    return { input, send: document.querySelector('button[aria-label="发送"]') };
  };

  it('★ 同一任务里连点两次「发送」→ 请求计数 1', async () => {
    replyMock.mockReturnValue(new Promise(() => {}));
    const { send } = await mount();
    await act(async () => { click(send); click(send); });
    expect(replyMock).toHaveBeenCalledTimes(1);
  });

  it('★ 连按两次回车、回车后又点发送 → 请求计数 1', async () => {
    replyMock.mockReturnValue(new Promise(() => {}));
    const { input, send } = await mount();
    await act(async () => { enter(input); enter(input); click(send); });
    await act(async () => { click(send); });
    expect(replyMock).toHaveBeenCalledTimes(1);
  });

  it('★ 常见问题按钮连点两次 → 请求计数 1', async () => {
    replyMock.mockReturnValue(new Promise(() => {}));
    await act(async () => { root.render(<AIServiceChat onClose={() => {}} />); });
    const quick = [...document.querySelectorAll('button')].find(b => b.textContent === '如何报名入学？');
    await act(async () => { click(quick); click(quick); });
    expect(replyMock).toHaveBeenCalledTimes(1);
  });

  it('☐ 答复回来之后守卫放开：下一条照常发出', async () => {
    const first = deferred<{ text: string; source: 'faq'; degraded: false; matched: true }>();
    replyMock.mockReturnValueOnce(first.promise).mockReturnValue(new Promise(() => {}));
    const { input } = await mount();
    await act(async () => { enter(input); enter(input); });
    await act(async () => { first.resolve({ text: '请见招生简章', source: 'faq', degraded: false, matched: true }); });
    await settle();
    await setValue(input, '上课方式？');
    await act(async () => { enter(input); });
    expect(replyMock).toHaveBeenCalledTimes(2);
  });
});

describe('代祷发布：一次提交只调一次 onSubmit', () => {
  const mount = async (onSubmit: (t: string, a: boolean) => Promise<boolean>) => {
    await act(async () => { root.render(<PrayerBottomSheet open onClose={() => {}} onSubmit={onSubmit} />); });
    await setValue(document.querySelector('textarea') as HTMLTextAreaElement, '求主医治我母亲');
    return [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '发布');
  };

  it('★ 同一任务里连点两次「发布」→ 请求计数 1', async () => {
    const submit = vi.fn(() => new Promise<boolean>(() => {}));
    const publish = await mount(submit);
    await act(async () => { click(publish); click(publish); });
    await act(async () => { click(publish); });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('☐ 失败返回之后可以重试：第二次才是新的一次', async () => {
    const first = deferred<boolean>();
    const submit = vi.fn().mockReturnValueOnce(first.promise).mockReturnValue(new Promise<boolean>(() => {}));
    const publish = await mount(submit);
    await act(async () => { click(publish); click(publish); });
    expect(submit).toHaveBeenCalledTimes(1);
    await act(async () => { first.resolve(false); });
    await settle();
    await act(async () => { click(publish); });
    expect(submit).toHaveBeenCalledTimes(2);
  });
});
