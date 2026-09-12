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
 * 校友圈「国度代祷墙」—— 它到底是不是真的。
 *
 * ## 缺口
 *
 * 这一栏是**源码里写死的三条**，而且配了三样编出来的东西：
 *
 * ```
 * count: 128 / 85 / 256      「N 位正在代祷」—— 没有任何数据来源
 * initialAvatar(`p${id}-${i}`) 三个凭空生成的头像，看起来像三个真人
 * timestamp: '刚刚更新'        不是任何真实时间
 * 「已参与代祷」toast          只改了本机 state，谁也收不到
 * ```
 *
 * ARCHITECTURE_RULES 的 Deprecated 清单里逐条点过名：
 * 「✗ 写死虚拟成员（initialAvatar 生成的三个头像）」「✗ 写死房间人数」。
 * WORKING_AGREEMENTS 第一条：**没有真实数据，就不做看起来很真实的 UI。**
 *
 * 更要紧的是：**真的代祷墙在祷告室，而且有后端**（prayer 12 个端点）。
 * 校友圈这一栏是一个有真实版本的功能的假复制品 —— 用户在这里「加入代祷」，
 * 以为自己参与了，实际上连一条记录都没有。ChatView 的「发布代祷」早就
 * 老老实实把人引去祷告室了，只有这一栏还留着。
 *
 * ## 本测试只碰这一栏
 *
 * 不连后端、不碰真实身份；CommunityView 的服务层全部替掉。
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
        initialTab="prayer"
        currentUserId="userA"
      />,
    );
  });
  await act(async () => { await Promise.resolve(); });
};

const text = () => document.body.textContent ?? '';
const avatarsInPrayerCards = () =>
  [...document.querySelectorAll('img')].filter(img =>
    (img.getAttribute('src') || '').startsWith('data:image/svg')).length;

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('校友圈代祷墙 · 不做看起来很真实的 UI', () => {
  it('★ 不显示编出来的代祷人数', async () => {
    await mount();
    expect(text()).toContain('国度代祷墙');        // 这一栏还在
    expect(text()).not.toContain('位正在代祷');
    for (const n of ['128', '85', '256']) {
      expect(text(), `写死的计数 ${n} 不该出现`).not.toContain(n);
    }
  });

  it('★ 不摆凭空生成的头像', async () => {
    await mount();
    expect(avatarsInPrayerCards()).toBe(0);
  });

  it('★ 不写「刚刚更新」这种假时间', async () => {
    await mount();
    expect(text()).not.toContain('刚刚更新');
  });

  it('★ 明说这几条是示例、这里没有发布通道', async () => {
    await mount();
    const note = document.querySelector('[data-testid="prayer-wall-sample"]');
    expect(note).not.toBeNull();
    expect(note!.textContent).toContain('示例');
    expect(note!.textContent).toContain('祷告室');
  });

  it('★ 给得出去真代祷墙的入口', async () => {
    await mount();
    const btn = [...document.querySelectorAll('button')]
      .find(b => /祷告室/.test(b.textContent || ''));
    expect(btn).not.toBeUndefined();
  });

  it('★ 不再提供「加入代祷」这种收不到的动作', async () => {
    await mount();
    expect(text()).not.toContain('加入代祷');
    expect(text()).not.toContain('已代祷');
  });
});
