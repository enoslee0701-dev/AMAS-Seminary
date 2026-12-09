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
/* ⚠ 名字要对上 CommunityView 里的导入（`isBackendConfigured as
   isFriendsBackendConfigured`）—— 替身里只给 `isFriendsBackendConfigured`
   会在打开「名录」那一屏时抛「No export is defined on the mock」。 */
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
 * 「群组」那一栏：成员数与「申请加入」说的是什么。
 *
 * ## 写死的人数
 *
 * 四张官方群卡片各挂一个数字：42 / 156 / 850 / 1205「位校友」。全仓没有群组
 * 面 —— 没有群成员接口，也没有任何地方能数出这些人。ARCHITECTURE_RULES 的
 * Deprecated 清单点过同一类：**✗ 写死房间人数**。
 *
 * ## 「申请加入」其实没有申请
 *
 * `handleJoinGroup` 做的全部事情是：往本机 `amas_joined_groups` 里记一笔、
 * 在会话列表插一条。没有任何请求发出去，没有任何人会看到这个「申请」，
 * 也没有人会批准 —— 可弹窗写的是「申请加入群组」「确认申请」，点完立刻
 * 「已加入」。用户会以为自己进了一个真的群。
 *
 * 处置：数字撤掉（换成群组自己的说明文字），措辞照实说 —— 这一步只是在这台
 * 设备上做个记号。**不删这一栏**，也不动已有的「本机没存下」那句提示。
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
        myRoom={null}
        setMyRoom={() => {}}
        posts={[]}
        setPosts={() => {}}
        conversations={[]}
        setConversations={() => {}}
        initialTab="directory"
        currentUserId="userA"
      />,
    );
  });
  await act(async () => { await Promise.resolve(); });
};

const text = () => document.body.textContent ?? '';
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error('找不到要点的东西');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { await Promise.resolve(); });
};
const tab = (label: string) => [...document.querySelectorAll('button')]
  .find(b => (b.textContent || '').includes(label));
const openGroups = async () => { await mount(); await click(tab('群组')); };

beforeEach(() => { document.body.innerHTML = ''; localStorage.clear(); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; localStorage.clear(); });

describe('群组那一栏 · 数不出来的就不写', () => {
  it('★ 不再挂写死的成员数', async () => {
    await openGroups();
    expect(text()).toContain('神学院教授群');          // 这一栏还在
    expect(text()).not.toContain('位校友');
    for (const n of ['42', '156', '850', '1205']) {
      expect(text(), `写死的人数 ${n} 不该出现`).not.toContain(n);
    }
  });

  it('★ 源码里也不再留 members 这个数字', async () => {
    const fs = await import('node:fs');
    // U-06 起校友圈拆成了几个文件，一起查
    const src = ['components/CommunityView.tsx', 'components/community/FeedTab.tsx', 'components/community/PrayerTab.tsx', 'components/community/DirectoryTab.tsx', 'components/community/CommentBar.tsx', 'components/community/CreateGroupModal.tsx'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
    expect(src).not.toMatch(/members:\s*\d+/);
  });
});

describe('加入群组 · 只是在这台设备上做个记号', () => {
  it('★ 弹窗不说「申请」，照实说没有人会收到', async () => {
    await openGroups();
    await click([...document.querySelectorAll('h4')].find(h => (h.textContent || '').includes('神学院教授群'))?.parentElement);
    expect(text()).not.toContain('申请加入群组');
    expect(text()).not.toContain('确认申请');
    expect(text()).toContain('不会有人收到');
  });

  it('★ 已有的「本机没存下」那句提示没被动过', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/CommunityView.tsx', 'utf8');
    expect(src).toContain('这台设备没能记住');
  });
});
