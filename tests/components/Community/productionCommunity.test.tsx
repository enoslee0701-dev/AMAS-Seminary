import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';

/** 正式版：没有示例内容，没有聊天。没有真内容就说「还没有」。（方案第七节 3、5 项默认决定） */
vi.mock('../../../services/features', () => ({
  features: { chat: false, samples: false, aiPastor: false, adminShortcut: false, languageSwitch: false },
}));
const remote = vi.hoisted(() => ({ posts: [] as unknown[], friends: [] as unknown[] }));
vi.mock('../../../services/postsService', () => ({
  listPosts: async () => ({ ok: true, data: remote.posts }),
  createPost: vi.fn(), deletePost: vi.fn(), likePost: vi.fn(), addComment: vi.fn(),
}));
vi.mock('../../../services/friendsService', async () => ({
  ...(await vi.importActual<object>('../../../services/friendsService')),
  isBackendConfigured: () => true,
  listIncoming: async () => ({ ok: true, data: [] }),
  listOutgoing: async () => ({ ok: true, data: [] }),
  listFriends: async () => ({ ok: true, data: remote.friends }),
}));

import CommunityView from '../../../components/CommunityView';
import type { CommunityPost } from '../../../components/community/data';

let host: HTMLDivElement; let root: Root;
const joined = vi.fn();
const settle = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };

const Harness: React.FC<{ tab: string }> = ({ tab }) => {
  const [posts, setPosts] = React.useState<CommunityPost[]>([]);
  return React.createElement(CommunityView as never, {
    activeVoiceRoom: null, setActiveVoiceRoom: joined, isRoomMinimized: false, setIsRoomMinimized: () => {},
    myRoom: null, setMyRoom: () => {}, posts, setPosts, initialTab: tab, conversations: [], setConversations: () => {},
    currentUserId: 'u-1', currentUserProfile: { name: '甲' },
  } as never);
};
const mount = async (tab: string) => {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(<Harness tab={tab} />); });
  await settle();
};
const text = () => document.body.textContent ?? '';
beforeEach(() => { remote.posts = []; remote.friends = []; joined.mockClear(); });
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); });

describe('正式版的校友圈', () => {
  it('房间列表没有编出来的排期、带领人和人数', async () => {
    await mount('rooms');
    expect(text()).toContain('祷告室');
    expect(text()).not.toMatch(/李教授|张院长|晨更祷告会|\+12|快速加入|热门/);
  });

  it('动态为空时说「还没有动态」，不摆示例', async () => {
    await mount('feed');
    expect(text()).toContain('还没有动态');
    expect(text()).not.toMatch(/林恩典|张彼得|示例/);
  });

  it('自己的动态能删，别人的不能', async () => {
    const base = { userAvatar: '', userRole: '', content: 'x', images: [], timestamp: '', likes: 0, comments: 0, likedByMe: false, likedByUsers: [], category: 'general' };
    remote.posts = [{ ...base, id: 'a', userId: 'u-1', userName: '甲' }, { ...base, id: 'b', userId: 'u-2', userName: '乙' }];
    await mount('feed');
    expect(document.querySelectorAll('[aria-label="删除这条动态"]')).toHaveLength(1);
  });

  it('代祷事项直接带进祷告室', async () => {
    await mount('prayer');
    expect(text()).not.toContain('示例');
    await act(async () => { [...document.querySelectorAll('button')].find(b => b.textContent === '进入祷告室')!.click(); });
    expect(joined).toHaveBeenCalledWith(expect.objectContaining({ id: 'prayer_room' }));
  });

  it('通讯录就是服务器上的好友；没有示例校友、没有聊天入口', async () => {
    remote.friends = [{ id: 'u-9', name: '真实好友', role: 'student' }];
    await mount('directory');
    expect(text()).toContain('真实好友');
    expect(text()).not.toMatch(/Sarah Chen|示例|最近消息|官方群组|发起群聊/);
  });
});
