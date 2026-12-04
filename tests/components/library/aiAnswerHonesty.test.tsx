import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FileText } from 'lucide-react';

const askMock = vi.fn();
/* ⚠ 替身要给齐**用到的每一个导出**：少了 aiFailed，组件里那句判断会
   抛 TypeError，被 catch 接住成「连不上」—— 看起来像产品在乱报原因，
   其实是夹具的问题。（同一个坑在 friendsService 的别名上踩过一次。） */
vi.mock('../../../services/geminiService', () => ({
  generateTheologicalResponse: (...a: unknown[]) => askMock(...a),
  aiFailed: (a: { ok?: boolean }) => a.ok !== true,
}));
vi.mock('../../../services/libraryService', () => ({
  listBooks: async () => ({ ok: true, data: [] }),
  listFavorites: async () => [],
  toggleFavorite: async () => ({ ok: true, data: true }),
}));
vi.mock('../../../services/supabaseAuth', () => ({ fetchRoles: async () => ['student'] }));

import LibraryView from '../../../components/LibraryView';

/**
 * 图书馆的「学术助手」：失败也被当成 AI 的回答显示出来。
 *
 * `generateTheologicalResponse` 无论成败都回一个**字符串**：
 *
 * ```
 * 没配密钥   「提示：尚未配置 GEMINI_API_KEY … 创建 .env 文件并填入 …
 *             后重启 dev server。」   ← 这话是说给开发看的，却发给了学员
 * 抛异常     「连接错误：无法连接到神学数据库，请稍后再试。」
 *             ← 根本没有什么「神学数据库」，是模型接口连不上
 * 空回复     「抱歉，我现在无法生成回应。」
 * ```
 *
 * 界面把这三句原样塞进答复卡片，底下还跟着一行
 * **「注：AI 生成内容仅供学术参考，请查考圣经原文。」**——
 * 于是一条系统错误被署名成了 AI 的神学回答。
 *
 * 处置：服务层只回结构化结果（成/败 + 原因），措辞交给界面；
 * 失败走单独的提示块，不进答复卡片，也不挂那行免责。
 *
 * 本机 fixture：模型客户端替身，不发真实请求、不用真实密钥。
 */

let host: HTMLDivElement;
let root: Root;

const text = () => document.body.textContent ?? '';
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const mount = async () => {
  act(() => { root.render(<LibraryView />); });
  await settle();
};
/** 切到「学术助手」并问一句。 */
const ask = async (q: string) => {
  const tab = [...document.querySelectorAll('button')].find(b => /学术助手|AI/.test(b.textContent || ''));
  act(() => { tab?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
  const input = document.querySelector('input[aria-label="向神学 AI 助手提问"]') as HTMLInputElement | null;
  if (!input) throw new Error('找不到提问输入框');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, q);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const form = input.closest('form');
  await act(async () => { form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await settle();
};

beforeEach(() => {
  askMock.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('学术助手 · 失败不是回答', () => {
  it('★ 没配 AI 服务：说不通，而且不跟学员讲 .env', async () => {
    askMock.mockResolvedValue({ ok: false, reason: 'not-configured' });
    await mount();
    await ask('什么是因信称义？');
    expect(text()).toContain('还没接通');
    expect(text()).not.toContain('.env');
    expect(text()).not.toContain('dev server');
    expect(text(), '这不是 AI 生成的内容').not.toContain('AI 生成内容仅供学术参考');
  });

  it('★ 连不上 / 超时：只说这次没拿到回答，不断言对面没处理（监督指出）', async () => {
    /* 上一版写的是「这次根本没问到」—— 超时只说明**我们没等到**，
       请求可能已经送达、模型也可能已经答过。那是一句没有凭据的断言，
       跟写入侧 writeOutcome 的规矩是同一条：结果不明就说不明。 */
    askMock.mockResolvedValue({ ok: false, reason: 'error' });
    await mount();
    await ask('什么是因信称义？');
    expect(text()).toContain('没能拿到回答');
    expect(text()).toContain('无法确定');
    expect(text(), '不许断言请求没送到').not.toContain('根本没问到');
    expect(text()).not.toContain('请求没送到或没等到答复');
    expect(text()).not.toContain('神学数据库');
    expect(text()).not.toContain('AI 生成内容仅供学术参考');
  });

  it('★ 真答出来了才进答复卡片，也才挂那行免责', async () => {
    askMock.mockResolvedValue({ ok: true, text: '因信称义是指……' });
    await mount();
    await ask('什么是因信称义？');
    expect(text()).toContain('因信称义是指……');
    expect(text()).toContain('AI 生成内容仅供学术参考');
  });
});

describe('服务层只回结果，不回文案', () => {
  it('★ 源码里不再把错误当答复字符串返回', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('services/geminiService.ts', 'utf8');
    expect(src).not.toContain('dev server');
    expect(src).not.toContain('神学数据库');
    expect(src).toContain("reason: 'not-configured'");
  });

  it('★ 语音房那个没人用的导入去掉了', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/VoiceRoom/VoiceRoomOverlay.tsx', 'utf8');
    expect(src).not.toContain('generateTheologicalResponse');
  });
});
