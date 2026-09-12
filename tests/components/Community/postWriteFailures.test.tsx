import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';

/**
 * 校友圈写操作失败时说什么。
 *
 * ## 缺口（同一缺陷的又一个入口，按规则 3 查出来的）
 *
 * `postsService` 的四个写入口全是 `if (!res.ok) return null`，于是界面只能猜：
 *
 * ```
 * 发帖失败    「未连接服务器，仅保存在本地」  —— 503 是服务器答了；401/403 更不是没连上
 * 评论失败    「未连接服务器，评论暂存本地」  —— 同上
 * 删除失败    「删除失败，请稍后重试」        —— 403 / 501 再试一百次也一样
 * 点赞失败    **一个字都不说**，心自己跳回去  —— 用户只会以为自己点错了
 * ```
 *
 * 第 25 轮定过规矩：只有 network 才说「连不上」，只有 401/403 才提权限，
 * 不可重试的不许说「稍后重试」。祷告室上一包已经按这条改完，校友圈还没有。
 *
 * 服务层整块替掉，逐种原因喂给界面，看它对用户说的那句话。不连后端。
 */

const createPostMock = vi.fn();
const likePostMock = vi.fn();
const deletePostMock = vi.fn();
const addCommentMock = vi.fn();

vi.mock('../../../services/postsService', () => ({
  listPosts: async () => [],
  createPost: (...a: unknown[]) => createPostMock(...a),
  likePost: (...a: unknown[]) => likePostMock(...a),
  deletePost: (...a: unknown[]) => deletePostMock(...a),
  addComment: (...a: unknown[]) => addCommentMock(...a),
  isPostsBackendConfigured: () => true,
}));
vi.mock('../../../services/friendsService', () => ({
  sendFriendRequest: async () => null,
  acceptFriendRequest: async () => null,
  rejectFriendRequest: async () => null,
  listIncoming: async () => [],
  listOutgoing: async () => [],
  listFriends: async () => [],
  cancelFriendRequest: async () => null,
  unfriend: async () => null,
  isBackendConfigured: () => false,
}));
vi.mock('../../../services/roomService', () => ({
  registerRoom: async () => ({ ok: false }),
  isBackendConfigured: () => false,
}));

import CommunityView from '../../../components/CommunityView';
import type { CommunityPost } from '../../../components/community/data';

const POST: CommunityPost = {
  id: 'srv-1', userId: 'u9', userName: '同工', userAvatar: '', userRole: 'student',
  content: '今天读经很有亮光', timestamp: '刚刚', likes: 3, comments: 0,
  likedByMe: false, likedByUsers: [], category: 'general', connectionStatus: 'none',
};

let host: HTMLDivElement;
let root: Root;
let toasts: string[] = [];
let posts: CommunityPost[] = [];

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const Harness: React.FC = () => {
    const [list, setList] = React.useState<CommunityPost[]>(posts);
    return (
      <CommunityView
        activeVoiceRoom={null}
        setActiveVoiceRoom={() => {}}
        isRoomMinimized={false}
        setIsRoomMinimized={() => {}}
        isMicOn={false}
        setIsMicOn={() => {}}
        myRoom={null}
        setMyRoom={() => {}}
        posts={list}
        setPosts={(p) => setList(p)}
        conversations={[]}
        setConversations={() => {}}
        initialTab="feed"
        currentUserId="u1"
      />
    );
  };
  await act(async () => { root.render(<Harness />); });
  await settle();
};
const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
const buttons = () => [...document.querySelectorAll('button')];
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const text = () => document.body.textContent ?? '';
const fail = (reason: string, status?: number) => ({ ok: false, reason, status });

/** 点赞按钮：帖子卡片上带赞数的那个。 */
const likeBtn = () => buttons().find(b => /^\s*3\s*$/.test((b.textContent || '').trim())
  || /点赞|赞/.test(b.getAttribute('aria-label') || ''));

beforeEach(() => {
  toasts = [];
  posts = [POST];
  vi.clearAllMocks();
  createPostMock.mockResolvedValue({ ok: true, data: { ...POST, id: 'srv-new' } });
  likePostMock.mockResolvedValue({ ok: true, data: { likes: 4, likedByMe: true } });
  deletePostMock.mockResolvedValue({ ok: true, data: true });
  addCommentMock.mockResolvedValue({ ok: true, data: { id: 'c1', content: 'x' } });
  /* showToast 是 CommunityView 内部的；用 DOM 里出现的提示文字断言。 */
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('校友圈点赞失败 · 不能一声不吭', () => {
  it('★ 503：说出原因，不是让心悄悄跳回去', async () => {
    likePostMock.mockResolvedValue(fail('unavailable', 503));
    await mount();
    const b = likeBtn();
    expect(b, '没找到点赞入口').not.toBeUndefined();
    await click(b);
    expect(likePostMock).toHaveBeenCalled();
    expect(text()).toContain('数据服务暂时不可用');
    expect(text()).not.toContain('连不上');
  });

  it('★ 401：提登录，不含糊', async () => {
    likePostMock.mockResolvedValue(fail('unauthorized', 401));
    await mount();
    await click(likeBtn());
    expect(text()).toContain('登录状态已失效');
  });

  it('★ 成功时不打扰', async () => {
    await mount();
    await click(likeBtn());
    expect(text()).not.toContain('没有完成');
  });
});
