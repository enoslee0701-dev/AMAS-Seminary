import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';

vi.mock('../../../services/postsService', () => ({
  listPosts: async () => ({ ok: true, data: [] }),   // C-016：改为带原因返回，空数组=服务端答复了空                       // 后端没内容：界面落回内置示例
  createPost: async () => ({ ok: false, reason: 'not-configured' }),
  deletePost: async () => ({ ok: false, reason: 'not-configured' }),
  likePost: async () => ({ ok: false, reason: 'not-configured' }),
  addComment: async () => ({ ok: false, reason: 'not-configured' }),
  isBackendConfigured: () => false,
}));
vi.mock('../../../services/friendsService', () => ({
  sendFriendRequest: async () => ({ ok: false, reason: 'not-configured' }),
  acceptFriendRequest: async () => ({ ok: false, reason: 'not-configured' }),
  rejectFriendRequest: async () => ({ ok: false, reason: 'not-configured' }),
  listIncoming: async () => ({ ok: false, reason: 'not-configured' }),
  listOutgoing: async () => ({ ok: false, reason: 'not-configured' }),
  listFriends: async () => ({ ok: false, reason: 'not-configured' }),
  unfriend: async () => ({ ok: false, reason: 'not-configured' }),
  cancelRequest: async () => ({ ok: false, reason: 'not-configured' }),
  isBackendConfigured: () => false,
}));
vi.mock('../../../services/roomService', () => ({
  registerRoom: async () => ({ ok: false }),
  isBackendConfigured: () => false,
}));

import CommunityView from '../../../components/CommunityView';
import { INITIAL_POSTS } from '../../../components/community/data';

/**
 * 校友动态：**后端没内容时这一栏显示的是源码里写死的那两条**，而且带着
 * 编出来的互动数据。
 *
 * ```
 * likedByMe: true          界面上那颗心是红的 —— 说「你赞过这条」，你没有
 * likedByUsers: [ me, … ]  赞过的人里第一个就是「你」
 * likes: 3 / 56            没有任何来源
 * commentList: […]         两条具名的评论
 * ```
 *
 * 「你赞过」这一条最要紧：它把一个动作安在**用户自己**头上。其余的（具名
 * 的人赞过、评论过）跟上一包的通知同类。
 *
 * 处置沿用已有做法（代祷墙 / 通讯录）：内容留着，但**说清楚它是内置示例**，
 * 并把编出来的互动清零。后端真有内容时这三条本来就会被整体替换掉，
 * 那时不该出现这句说明。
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
        posts={INITIAL_POSTS}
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

beforeEach(() => { document.body.innerHTML = ''; localStorage.clear(); });
/* 有两条用例只看数据、根本不挂组件 —— 收尾要容得下「这次没挂」。 */
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  root = undefined as unknown as Root;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('校友动态 · 内置示例要说清楚', () => {
  it('★ 不说「你赞过」—— 那是用户自己的动作', async () => {
    expect(INITIAL_POSTS.some(p => p.likedByMe)).toBe(false);
    expect(INITIAL_POSTS.some(p => (p.likedByUsers || []).some(u => u.id === 'me'))).toBe(false);
  });

  it('★ 编出来的赞数与评论数清零', async () => {
    for (const p of INITIAL_POSTS) {
      expect(p.likes, `${p.id} 的赞数没有来源`).toBe(0);
      expect(p.comments, `${p.id} 的评论数没有来源`).toBe(0);
      expect(p.commentList ?? [], `${p.id} 的具名评论是编的`).toHaveLength(0);
    }
  });

  it('★ 这一栏挂一句说明，内容本身留着', async () => {
    await mount();
    expect(text()).toContain('内置的示例动态');
    expect(text()).toContain('林恩典');            // 三条内容还在
    expect(INITIAL_POSTS).toHaveLength(2);   // 种子就是两条
  });

  it('★ 后端真有动态时不出现这句说明', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const real = [{ ...INITIAL_POSTS[0], id: 'r1', userName: '真实用户', isSample: undefined }];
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
          posts={real as typeof INITIAL_POSTS}
          setPosts={() => {}}
          conversations={[]}
          setConversations={() => {}}
          initialTab="feed"
          currentUserId="userA"
        />,
      );
    });
    await act(async () => { await Promise.resolve(); });
    expect(text()).toContain('真实用户');
    expect(text()).not.toContain('内置的示例动态');
  });
});
