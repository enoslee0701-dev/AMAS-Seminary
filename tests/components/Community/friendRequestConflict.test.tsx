import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';

/**
 * 发好友申请拿到 409 之后，界面该说什么。
 *
 * ## 缺口（监督在 d6f39ac 上指出的契约问题）
 *
 * 后端那句 `Request already pending.` 来自 `pendingBetween(a, b)`，
 * 而它查的是**任一方向**（`backend/src/staging/friendStore.ts`）：
 *
 * ```
 * 对方先给我发了申请 → 我去点「加好友」→ 后端回 409 Request already pending.
 * → 上一版界面说「给对方的申请已经在了，等对方确认」
 * → **双方互等**，而真正该做的是我去处理那条 incoming
 * ```
 *
 * 所以 409 之后不能猜方向，要重新读 incoming / outgoing / friends 再说话；
 * 读不出来就如实说读不出来。
 *
 * 服务层整块替掉，不连后端。
 */

const sendMock = vi.fn();
const listIncomingMock = vi.fn();
const listOutgoingMock = vi.fn();
const listFriendsMock = vi.fn();

vi.mock('../../../services/friendsService', () => ({
  sendFriendRequest: (...a: unknown[]) => sendMock(...a),
  acceptFriendRequest: async () => ({ ok: true, data: { accepted: true } }),
  rejectFriendRequest: async () => ({ ok: true, data: true }),
  cancelFriendRequest: async () => ({ ok: true, data: true }),
  unfriend: async () => ({ ok: true, data: true }),
  listIncoming: (...a: unknown[]) => listIncomingMock(...a),
  listOutgoing: (...a: unknown[]) => listOutgoingMock(...a),
  listFriends: (...a: unknown[]) => listFriendsMock(...a),
  isBackendConfigured: () => true,
}));
vi.mock('../../../services/postsService', () => ({
  listPosts: async () => ({ ok: true, data: [] }),   // C-016：改为带原因返回，空数组=服务端答复了空
  createPost: async () => ({ ok: false, reason: 'not-configured' }),
  likePost: async () => ({ ok: false, reason: 'not-configured' }),
  deletePost: async () => ({ ok: false, reason: 'not-configured' }),
  addComment: async () => ({ ok: false, reason: 'not-configured' }),
  isPostsBackendConfigured: () => false,
}));
vi.mock('../../../services/roomService', () => ({
  registerRoom: async () => ({ ok: false }),
  isBackendConfigured: () => false,
}));

import CommunityView from '../../../components/CommunityView';
import { INITIAL_CONTACTS } from '../../../components/community/data';

/** 通讯录里第一个 status === 'none' 的人，就是能点「加好友」的那个。 */
const TARGET = INITIAL_CONTACTS.find(c => c.status === 'none')!;

let host: HTMLDivElement;
let root: Root;

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <CommunityView
        activeVoiceRoom={null} setActiveVoiceRoom={() => {}}
        isRoomMinimized={false} setIsRoomMinimized={() => {}}
        isMicOn={false} setIsMicOn={() => {}}
        myRoom={null} setMyRoom={() => {}}
        posts={[]} setPosts={() => {}}
        conversations={[]} setConversations={() => {}}
        initialTab="directory" currentUserId="me"
      />,
    );
  });
  await settle();
};
const settle = async () => {
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const text = () => document.body.textContent ?? '';
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

/** 切到通讯录那一栏，点目标联系人卡片上的加好友。 */
const addFriend = async () => {
  /* 「通讯录」有两颗：顶层那一栏一颗，目录里的子页签一颗。要点的是子页签。 */
  const tabs = [...document.querySelectorAll('button')].filter(b => /通讯录/.test(b.textContent || ''));
  await click(tabs[tabs.length - 1]);
  /* 先锁最小的那个含名字的元素（多半是名字本身那一格），再往上爬到**第一个
     带按钮的祖先** —— 那就是这一行的卡片。直接往上爬固定层数会命中整列表，
     取到别人的按钮（这条踩过）。 */
  const leaf = [...document.querySelectorAll('div, span, p')]
    .filter(d => (d.textContent || '').includes(TARGET.name))
    .sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0];
  if (!leaf) throw new Error(`通讯录里没有 ${TARGET.name} 这一行`);
  let card: Element | null = leaf;
  while (card && card.querySelectorAll('button').length === 0) card = card.parentElement;
  const btns = [...(card?.querySelectorAll('button') ?? [])];
  if (btns.length === 0) throw new Error(`${TARGET.name} 那一行里没有按钮`);
  await click(btns[btns.length - 1]);
};

beforeEach(() => {
  vi.clearAllMocks();
  /* C-013：listIncoming / listOutgoing 改为与 listFriends 同样带原因返回 */
  listIncomingMock.mockResolvedValue({ ok: true, data: [] });
  listOutgoingMock.mockResolvedValue({ ok: true, data: [] });
  listFriendsMock.mockResolvedValue({ ok: true, data: [] });
  sendMock.mockResolvedValue({ ok: true, data: { requestId: 'req-new' } });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('409 之后按真实方向说话', () => {
  it('★ 其实是对方先发的：让我去处理，不许说「等对方确认」', async () => {
    sendMock.mockResolvedValue({ ok: true, data: { conflict: true, conflictKind: 'request-exists' } });
    listIncomingMock.mockResolvedValue({ ok: true, data: [
      { id: 'req-in', fromUserId: TARGET.id, fromUserName: TARGET.name, createdAt: Date.now() },
    ] });
    await mount();
    await addFriend();

    expect(text()).toContain('已经先给你发了好友申请');
    expect(text()).not.toContain('等对方确认');
  });

  it('★ 确实是我发的：才说等对方确认', async () => {
    sendMock.mockResolvedValue({ ok: true, data: { conflict: true, conflictKind: 'request-exists' } });
    listOutgoingMock.mockResolvedValue({ ok: true, data: [
      { id: 'req-out', toUserId: TARGET.id, toUserName: TARGET.name, createdAt: Date.now() },
    ] });
    await mount();
    await addFriend();
    expect(text()).toContain('等对方确认');
  });

  it('★ 本地视图过期、其实已经是好友：重读之后标成已连接', async () => {
    /* 真实时序：进房时那一次还没查到（所以卡片上还有「加好友」），
       点下去才拿到 409，重读时才发现两人已经是好友。
       —— 引导时就返回好友的话，卡片会直接变成已连接，根本没有这颗按钮可点。 */
    sendMock.mockResolvedValue({ ok: true, data: { conflict: true, conflictKind: 'already-friends' } });
    listFriendsMock
      .mockResolvedValueOnce({ ok: true, data: [] })                               // 进房那一次
      .mockResolvedValue({ ok: true, data: [{ id: TARGET.id, name: TARGET.name, role: 'student' }] });  // 冲突后重读
    await mount();
    await addFriend();
    expect(text()).toContain('已经是好友');
  });

  it('★ 三份都查不出来：如实说没查清，不编一个方向', async () => {
    sendMock.mockResolvedValue({ ok: true, data: { conflict: true, conflictKind: 'unknown' } });
    listIncomingMock.mockRejectedValue(new Error('boom'));
    listOutgoingMock.mockRejectedValue(new Error('boom'));
    listFriendsMock.mockRejectedValue(new Error('boom'));
    await mount();
    await addFriend();
    expect(text()).toContain('没查清是哪一种');
    expect(text()).not.toContain('等对方确认');
  });
});
