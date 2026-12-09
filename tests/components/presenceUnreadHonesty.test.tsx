import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 在线绿点与未读红点：**这一版没有任何地方能知道这两件事**。
 *
 * ## 绿点
 *
 * 联系人头像右下角那颗绿点由 `conv.isOnline` 画，而 `isOnline` 只来自源码里
 * 写死的种子（ChatView 与 components/community/data.ts 各一份，两处都把
 * 「教务处通知」和「林恩典」写成 true）。全仓只有 `roomPresenceService`
 * 一个 presence 面，那是**语音房的在线人数**，跟联系人是不是在线没关系 ——
 * 也就是说，这颗绿点在说一件 App 无从知道的事。
 *
 * ## 红点
 *
 * 底部导航那个数字是 `conversations.reduce(... c.unread)`，种子里写死
 * 2 + 1 = 3。点进会话时 `handleChatClick` 会把那一条清零，可 `conversations`
 * 每次启动都从种子重算 —— 于是**每次重开 App，那 3 条「未读」又回来了**，
 * 而从来没有人发过这些消息（这一版聊天没有传输层）。
 *
 * ## 这一包不做的事
 *
 * 不删示例会话本身（那是内容，另有其事），只把**推断不出来的状态**拿掉：
 * 没有 presence 通道就不画在线，没有投递就没有未读。代码里的两条渲染分支
 * 都留着，真接上以后照常能用。
 *
 * 本机 fixture：存储层替身，不连后端。
 */

vi.mock('../../services/chatMessages', () => ({
  loadChatMessages: () => null,
  saveChatMessages: () => ({ persisted: true }),
  appendToChats: () => ({ persisted: true }),
  CHAT_SAVE_FAILED_MESSAGE: '这次的会话内容没能存到这台设备上，重开 App 后会回到上次保存的状态。',
}));

import ChatView from '../../components/ChatView';
import { INITIAL_CONVERSATIONS } from '../../components/community/data';

let host: HTMLDivElement;
let root: Root;

const mount = async (chatId = 'c1') => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ChatView onBack={() => {}} initialChatId={chatId} currentUserId="u1" />);
  });
  await act(async () => { await Promise.resolve(); });
};
/** 头像右下角那颗绿点：绝对定位 + 绿底 + 圆。 */
const onlineDots = () =>
  host.querySelectorAll('[class*="absolute"][class*="bg-emerald-500"][class*="rounded-full"]').length;

afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('没有 presence 通道就不画在线', () => {
  it('★ 会话顶栏不再出现在线绿点', async () => {
    await mount('c1');
    expect(onlineDots()).toBe(0);
  });

  it('★ 两份种子里都没有 isOnline: true', async () => {
    const fs = await import('node:fs');
    for (const f of ['components/ChatView.tsx', 'components/community/data.ts']) {
      expect(fs.readFileSync(f, 'utf8'), f).not.toContain('isOnline: true');
    }
    expect(INITIAL_CONVERSATIONS.some(c => c.isOnline)).toBe(false);
  });

  it('★ 联系人本身照常显示（只去掉状态，不删人）', async () => {
    await mount('c1');
    expect(host.textContent ?? '').toContain('教务处通知');
    expect(INITIAL_CONVERSATIONS).toHaveLength(4);
  });
});

describe('没有投递就没有未读', () => {
  it('★ 种子里不再带未读数（底部导航那个 3 的来源）', async () => {
    const total = INITIAL_CONVERSATIONS.reduce((a, c) => a + (c.unread || 0), 0);
    expect(total).toBe(0);
  });

  it('★ 未读仍是每条会话自己的字段，渲染分支没被删掉', async () => {
    const fs = await import('node:fs');
    // U-06 起通讯录一栏拆到了 community/DirectoryTab.tsx
    const src = fs.readFileSync('components/community/DirectoryTab.tsx', 'utf8');
    expect(src).toContain('conv.unread > 0');   // 真接上以后照常能用
    expect(INITIAL_CONVERSATIONS.every(c => typeof c.unread === 'number')).toBe(true);
  });
});
