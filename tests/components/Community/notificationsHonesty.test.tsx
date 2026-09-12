import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';

vi.mock('../../../services/postsService', () => ({
  listPosts: async () => ({ ok: false, reason: 'not-configured' }),
  createPost: async () => ({ ok: false, reason: 'not-configured' }),
  likePost: async () => ({ ok: false, reason: 'not-configured' }),
  deletePost: async () => ({ ok: false, reason: 'not-configured' }),
  isPostsBackendConfigured: () => false,
}));
vi.mock('../../../services/friendsService', () => ({
  listFriends: async () => ({ ok: false, reason: 'not-configured' }),
  listRequests: async () => ({ ok: false, reason: 'not-configured' }),
  sendRequest: async () => ({ ok: false, reason: 'not-configured' }),
  acceptRequest: async () => ({ ok: false, reason: 'not-configured' }),
  declineRequest: async () => ({ ok: false, reason: 'not-configured' }),
  cancelRequest: async () => ({ ok: false, reason: 'not-configured' }),
  unfriend: async () => ({ ok: false, reason: 'not-configured' }),
  isFriendsBackendConfigured: () => false,
}));
vi.mock('../../../services/roomService', () => ({
  registerRoom: async () => ({ ok: false }),
  isBackendConfigured: () => false,
}));

import CommunityView from '../../../components/CommunityView';

/**
 * 「消息通知」那一屏：**三条通知是源码里写死的，而且指名道姓**。
 *
 * ```
 * 张彼得      赞了你的动态      5分钟前
 * Sarah Chen  评论: 加油！      10分钟前
 * 教务处      发布了新公告      1小时前
 * ```
 *
 * 全仓没有任何通知面 —— 没有 `/api/notifications`，也没有任何东西会把
 * 点赞 / 评论推到这里（帖子那边确实有后端，但它不产生通知）。所以这三条
 * 说的是**三个具名的人对「你的动态」做过的事**，而那从未发生；每台设备、
 * 每个账号、每次打开都一模一样。铃铛上那颗红点同理：点「全部标为已读」
 * 能按掉，重开 App 又回来。
 *
 * 这比上一包的绿点更进一步 —— 它把行为安到了具体的人头上。
 *
 * 处置照 §「未实现的能力不得伪装存在」：把编出来的三条撤掉，这一屏留着，
 * 空的时候说清楚这一版还没有接通知。渲染分支不动，真接上以后照常能用。
 *
 * 本机 fixture：服务层全部替身，不连后端。
 */

let host: HTMLDivElement;
let root: Root;

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <CommunityView
        activeVoiceRoom={null}
        setActiveVoiceRoom={() => {}}
        isRoomMinimized={false}
        setIsRoomMinimized={() => {}}
        isMicOn={false}
        setIsMicOn={() => {}}
        myRoom={null}
        setMyRoom={() => {}}
        posts={[]}
        setPosts={() => {}}
        conversations={[]}
        setConversations={() => {}}
        initialTab="feed"
        currentUserId="userA"
      />,
    );
  });
  await act(async () => { await Promise.resolve(); });
};

const text = () => document.body.textContent ?? '';
const bell = () => [...document.querySelectorAll('button')]
  .find(b => b.getAttribute('aria-label') === '通知') as HTMLButtonElement | undefined;
const redDot = () => bell()?.querySelector('[class*="bg-rose-500"][class*="rounded-full"]') ?? null;
const openBell = async () => {
  const b = bell();
  if (!b) throw new Error('找不到通知按钮');
  await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { await Promise.resolve(); });
};

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('消息通知 · 没有通知面就不编通知', () => {
  it('★ 不再把行为安到具名的人头上', async () => {
    await mount();
    await openBell();
    expect(text()).toContain('消息通知');            // 这一屏还在
    for (const s of ['赞了你的动态', '评论: 加油！', '发布了新公告', 'Sarah Chen']) {
      expect(text(), `编出来的通知「${s}」不该出现`).not.toContain(s);
    }
  });

  it('★ 空的时候说清楚这一版还没有接通知', async () => {
    await mount();
    await openBell();
    expect(text()).toContain('还没有接通知');
  });

  it('★ 铃铛上不再常年挂着红点', async () => {
    await mount();
    expect(redDot()).toBeNull();
  });

  it('★ 渲染分支留着：真有通知时照常画，也照常能标已读', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/CommunityView.tsx', 'utf8');
    expect(src).toContain('notifications.map');
    expect(src).toContain('handleMarkAllNotificationsAsRead');
    expect(src).toContain('unreadNotifications &&');
  });
});
