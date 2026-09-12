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
/* 替身的键对的是**导出名**（CommunityView 用的是
   `isBackendConfigured as isFriendsBackendConfigured`），上一包在这里踩过。 */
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
import { INITIAL_CONTACTS } from '../../../components/community/data';

/**
 * 通讯录那一栏：这五个人是谁，以及「待通过」是谁说的。
 *
 * ## 「待通过」
 *
 * 种子里 Sarah Chen 写着 `status: 'received'`，界面上就是一句
 * **「待通过」** —— 意思是这个人向你发过好友申请。可这一版在没有后端时
 * 根本没有好友申请这回事，源码注释自己写着「decorative contact statuses」。
 * 装好 App 的每个人，都会看到同一个人向他发过申请。
 *
 * ## 这五个人
 *
 * 都是源码里写死的示例校友（连 Sarah Chen 的电话和邮箱都编了一份，虽然
 * 界面上从没显示过）。后端接上之后也只是把**匹配到的 id** 标成好友，
 * 列表本身仍是这五条 —— 所以要说清楚它是示例，不是学院的真实名录。
 *
 * 处置：状态回到「没关系」；编出来的联系方式删掉；这一栏加一句说明。
 * 人不删（那是示例内容，删了这一栏就空着更难懂）。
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
/* 「通讯录」这三个字有两处：顶部的大分栏，和它下面的子分栏。
   取最后一个 —— 第一版探针点中了大分栏，于是一直停在「最近消息」上。 */
const openContacts = async () => {
  await mount();
  const tabs = [...document.querySelectorAll('button')].filter(b => (b.textContent || '').includes('通讯录'));
  await click(tabs[tabs.length - 1]);
};

beforeEach(() => { document.body.innerHTML = ''; localStorage.clear(); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; localStorage.clear(); });

describe('通讯录 · 没有好友面就没有「待通过」', () => {
  it('★ 不再有人凭空向你发过申请', async () => {
    await openContacts();
    expect(text()).toContain('Sarah Chen');        // 人还在
    expect(text()).not.toContain('待通过');
    expect(INITIAL_CONTACTS.every(c => c.status === 'none')).toBe(true);
  });

  it('★ 编出来的电话和邮箱不留在源码里', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/community/data.ts', 'utf8');
    expect(src).not.toContain('+852 9876 5432');
    expect(src).not.toContain('sarah.chen@amas.hk');
  });
});

describe('通讯录 · 说清楚这是示例', () => {
  it('★ 这一栏挂一句说明', async () => {
    await openContacts();
    expect(text()).toContain('示例');
    expect(text()).toContain('不是学院的真实名录');
  });

  it('★ 五个人都还在，加好友的入口也还在', async () => {
    await openContacts();
    expect(INITIAL_CONTACTS).toHaveLength(5);
    for (const n of ['Sarah Chen', '金大卫', '王以诺', 'Maria Santos', '李恩惠']) {
      expect(text()).toContain(n);
    }
  });
});
