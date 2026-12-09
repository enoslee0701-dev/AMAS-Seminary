import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';

vi.mock('../../../services/postsService', () => ({
  listPosts: async () => ({ ok: true, data: [] }),   // C-016：改为带原因返回，空数组=服务端答复了空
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

/**
 * 校友圈里「我」是谁。
 *
 * 这一屏所有代表当前用户的地方用的都是 `MOCK_USER` —— 源码里那个「张神学生
 * · M.Div」：
 *
 * ```
 * 动态流封面上的名字        写的是张神学生
 * 发帖入口的头像            是张神学生的
 * 你发的动态 / 分享房间      userName: MOCK_USER.name
 * 你写的评论                userName: MOCK_USER.name
 * 你点的赞                  likedByUsers 里塞的是 MOCK_USER
 * ```
 *
 * 也就是说：**你说的话被署上了别人的名字**。前几包是替别人认账（某某赞了你）、
 * 替你认账（你赞过这条），这一条是把你写的东西挂到一个不存在的人头上。
 *
 * 真实身份 App 里一直有（`currentUser`），只是没传进这一屏。
 * 不知道是谁的时候用「我」，不拿一个编出来的人顶上。
 *
 * 本机 fixture：服务层全部替身，不连后端、不碰真实身份。
 */

let host: HTMLDivElement;
let root: Root;

const mount = async (profile?: { name?: string; avatar?: string; degree?: string }) => {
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
        myRoom={null}
        setMyRoom={() => {}}
        posts={[]}
        setPosts={() => {}}
        conversations={[]}
        setConversations={() => {}}
        initialTab="feed"
        currentUserId="userA"
        currentUserProfile={profile}
      />,
    );
  });
  await act(async () => { await Promise.resolve(); });
};

const text = () => document.body.textContent ?? '';

beforeEach(() => { document.body.innerHTML = ''; localStorage.clear(); });
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  root = undefined as unknown as Root;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('校友圈里的「我」用的是真身份', () => {
  it('★ 登录了就显示登录的那个人', async () => {
    await mount({ name: '陈恩果', degree: 'M.Div 2025' });
    expect(text()).toContain('陈恩果');
    expect(text()).not.toContain('张神学生');
  });

  it('★ 不知道是谁时用「我」，不拿编出来的人顶上', async () => {
    await mount(undefined);
    expect(text()).not.toContain('张神学生');
  });

  it('★ 源码里不再用 MOCK_USER 代表当前用户', async () => {
    const fs = await import('node:fs');
    // U-06 起校友圈拆成了几个文件，一起查
    const src = ['components/CommunityView.tsx', 'components/community/FeedTab.tsx', 'components/community/PrayerTab.tsx', 'components/community/DirectoryTab.tsx', 'components/community/CommentBar.tsx', 'components/community/CreateGroupModal.tsx'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
    expect(src).not.toContain('MOCK_USER.name');
    expect(src).not.toContain('MOCK_USER.avatar');
    expect(src).not.toContain('MOCK_USER.degree');
  });

  it('★ App 也不再用编出来的人给分享到校友圈署名', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('App.tsx', 'utf8');
    expect(src).not.toContain('MOCK_USER.name');
    expect(src).not.toContain('MOCK_USER.avatar');
    expect(src).not.toContain('MOCK_USER.degree');
  });
});
