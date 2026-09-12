import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 聊天：**这一版没有传输层**，界面就不能有送达 / 已读的样子。
 *
 * ## 缺口
 *
 * §18.1 记得很清楚：聊天「没有任何后端，消息只存在自己这边，**对方收不到**」。
 * §25 把措辞改成了「放入本机会话」。但界面上还留着一枚**蓝色的已读勾**：
 *
 * ```tsx
 * {msg.isMe && msg.status === 'read' && <CheckCircle … className="text-blue-500" />}
 * ```
 *
 * 带 `status: 'read'` 的那几条是源码里写死的会话种子，摆在用户自己的历史里 ——
 * 于是界面在说「对方读过你这条消息」，而那条消息从来没有送到任何人手上。
 * ARCHITECTURE_RULES 的 Deprecated 清单点过这一类：**未实现的能力不得伪装存在**。
 *
 * ## 另一条
 *
 * `saveChatMessages(...)` 的返回值没人看。配额满 / 隐私模式下写不进去，
 * 重开 App 会回到上次保存的状态，而界面一个字都不说。
 * （措辞按收藏那轮的教训写：不许断言「会消失」，说「回到上次保存的状态」。）
 *
 * 本机 fixture：存储层替身，不连后端。
 */

const saveMock = vi.fn();
const loadMock = vi.fn();

vi.mock('../../services/chatMessages', () => ({
  loadChatMessages: (...a: unknown[]) => loadMock(...a),
  saveChatMessages: (...a: unknown[]) => saveMock(...a),
  appendToChats: () => ({ persisted: true }),
  CHAT_SAVE_FAILED_MESSAGE: '这次的会话内容没能存到这台设备上，重开 App 后会回到上次保存的状态。',
}));

import ChatView from '../../components/ChatView';

let host: HTMLDivElement;
let root: Root;

/* c2 是那条**自己发出去**的种子会话（`isMe: true, status: 'read'`）——
   已读勾就画在这里。c1 两条都是对方发的，看不到这枚勾。 */
const mount = async (userId: string | null = 'u1', chatId = 'c2') => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ChatView onBack={() => {}} initialChatId={chatId} currentUserId={userId} />);
  });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};
const text = () => host.textContent ?? '';
/** 蓝色的那枚已读勾。 */
const readTicks = () => host.querySelectorAll('.text-blue-500').length;

beforeEach(() => {
  vi.clearAllMocks();
  loadMock.mockReturnValue(null);
  saveMock.mockReturnValue({ persisted: true });
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('没有传输层就不许有已读的样子', () => {
  it('★ 界面上不再出现「对方已读」那枚勾', async () => {
    await mount();
    expect(readTicks()).toBe(0);
  });

  it('★ 源码里也不再按 status === "read" 画勾', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/ChatView.tsx', 'utf8');
    expect(src).not.toContain("msg.status === 'read' && <CheckCircle");
  });

  it('★ 时间照常显示（这条是真的，没被一起去掉）', async () => {
    await mount();
    expect(text()).toMatch(/\d{2}:\d{2}|昨天/);
  });
});

describe('本机存不下要说一句', () => {
  it('★ persisted=false 时给出提示，且不断言消息会消失', async () => {
    saveMock.mockReturnValue({ persisted: false });
    await mount('u1');
    expect(text()).toContain('没能存到这台设备上');
    expect(text()).toContain('回到上次保存的状态');
    expect(text()).not.toContain('会消失');
  });

  it('★ 存下了就安静', async () => {
    await mount('u1');
    expect(text()).not.toContain('没能存到这台设备上');
  });

  it('★ 没有身份时本来就不写，不该拿这个去烦用户', async () => {
    saveMock.mockReturnValue({ persisted: false });
    await mount(null);
    expect(text()).not.toContain('没能存到这台设备上');
  });
});
