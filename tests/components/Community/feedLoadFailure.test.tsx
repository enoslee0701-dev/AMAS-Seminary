import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';

/**
 * C-016 · 校友动态：「没问到」不能说成「后端还没接通」。
 *
 * `listPosts` 失败时返回 `[]`，界面于是保留内置示例，并挂那句
 * 「以下是 App 内置的示例动态…**学院后端接通后会换成真实动态**」——
 * 可后端明明接通了，只是这次没取到（断网 / 5xx / 答复读不出）。
 * 说法一错，用户会以为「学院还没上线」，而不是「再试一次」。
 *
 * 合同：取不到就说这次没取到、给出原因与重新加载；服务端真答复了空才沿用示例那句话。
 */

const listPostsMock = vi.fn();
vi.mock('../../../services/postsService', () => ({
  listPosts: (...a: unknown[]) => listPostsMock(...a),
  createPost: async () => ({ ok: false, reason: 'not-configured' }),
  deletePost: async () => ({ ok: false, reason: 'not-configured' }),
  likePost: async () => ({ ok: false, reason: 'not-configured' }),
  addComment: async () => ({ ok: false, reason: 'not-configured' }),
  isBackendConfigured: () => true,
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

let host: HTMLDivElement;
let root: Root;

/** posts 由父层持有（真实用法如此）——用空函数的话远端那份根本写不回界面。 */
function Harness() {
  const [posts, setPosts] = React.useState(INITIAL_POSTS);
  return (
    <CommunityView
      activeVoiceRoom={null} setActiveVoiceRoom={() => {}}
      isRoomMinimized={false} setIsRoomMinimized={() => {}}
      isMicOn={false} setIsMicOn={() => {}}
      myRoom={null} setMyRoom={() => {}}
      posts={posts} setPosts={setPosts as never}
      conversations={[]} setConversations={() => {}}
      initialTab="feed" currentUserId="userA"
    />
  );
}

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<Harness />); });
  await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
};
const text = () => document.body.textContent ?? '';
const button = (t: string) => [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === t);

beforeEach(() => { listPostsMock.mockReset(); document.body.innerHTML = ''; localStorage.clear(); });
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('C-016 · 动态取不到时', () => {
  it('★ 说这次没取到并给重新加载，不说「后端接通后会换成真实动态」', async () => {
    listPostsMock.mockResolvedValue({ ok: false, reason: 'network' });
    await mount();
    expect(text()).toContain('这次没能取到学院动态');
    expect(text()).toContain('连不上');                     // 原因照 apiResult 的说法转述
    expect(text()).not.toContain('学院后端接通后会换成真实动态');
    expect(button('重新加载')).toBeDefined();
  });

  it('★ 重新加载取到了：换成真实动态，提示消失', async () => {
    listPostsMock
      .mockResolvedValueOnce({ ok: false, reason: 'network' })
      .mockResolvedValueOnce({ ok: true, data: [{ ...INITIAL_POSTS[0], id: 'r1', userName: '真实用户', isSample: undefined }] });
    await mount();
    await act(async () => { button('重新加载')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
    expect(text()).toContain('真实用户');
    expect(text()).not.toContain('这次没能取到学院动态');
  });

  it('☐ 服务端真答复了空：沿用「内置示例」那句，不说取不到', async () => {
    listPostsMock.mockResolvedValue({ ok: true, data: [] });
    await mount();
    expect(text()).toContain('内置的示例动态');
    expect(text()).not.toContain('这次没能取到学院动态');
    expect(button('重新加载')).toBeUndefined();
  });

  it('☐ 取到了真实动态：两句都不出现', async () => {
    listPostsMock.mockResolvedValue({ ok: true, data: [{ ...INITIAL_POSTS[0], id: 'r1', userName: '真实用户', isSample: undefined }] });
    await mount();
    expect(text()).toContain('真实用户');
    expect(text()).not.toContain('内置的示例动态');
    expect(text()).not.toContain('这次没能取到学院动态');
  });
});
