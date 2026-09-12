import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 祷告室写入口失败时说什么。
 *
 * ## 缺口
 *
 * `prayerRoomService` 所有请求都走同一个 `call<T>`，而它原来长这样：
 *
 * ```ts
 * if (!res.ok) return null;     // 状态码连 console 都没进
 * catch { return null; }        // 网络失败静默降级
 * ```
 *
 * 401 / 403 / 501 / 503 / 5xx / 请求根本没发出去，到界面上**全都是 null**，
 * 面板只能说一句「发布失败，请稍后再试」。这正是第 25 轮在书目 / 公告 / 课件上
 * 修掉的那条 —— 而代祷墙是**真有后端**的（prayer 12 个端点）：说错了归因，
 * 用户要么白查网络，要么以为自己没权限；503 之下「稍后再试」还说得过去，
 * 403 / 501 之下再试一百次也一样。
 *
 * ## 这里验什么
 *
 * 服务层整块替掉，逐种原因喂给面板，看它对用户说的那句话。
 * 分类本身（状态码 → 原因）由 services/apiResult.ts 的既有单测覆盖，不重复。
 * 不连后端、不碰真实身份。
 */

const postShareMock = vi.fn();
const setIntercessionMock = vi.fn();
const deleteShareMock = vi.fn();
const saveTopicsMock = vi.fn();
const fetchRoomMock = vi.fn();

vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>(
    '../../../services/prayerRoomService');
  return {
    ...actual,
    isPrayerBackendConfigured: () => true,
    joinRoom: async () => ({ ok: true, roomId: 'prayer_room', memberCount: 1 }),
    leaveRoom: async () => ({ ok: true, roomId: 'prayer_room' }),
    sendHeartbeat: async () => ({ ok: true }),
    leavePresence: async () => ({ ok: true }),
    fetchPrayerRoom: (...a: unknown[]) => fetchRoomMock(...a),
    postPrayerShare: (...a: unknown[]) => postShareMock(...a),
    setIntercession: (...a: unknown[]) => setIntercessionMock(...a),
    deletePrayerShare: (...a: unknown[]) => deleteShareMock(...a),
    savePrayerTopics: (...a: unknown[]) => saveTopicsMock(...a),
  };
});

import PrayerRoomPanel from '../../../components/VoiceRoom/PrayerRoomPanel';

const SHARE = {
  id: 'share-1', text: '求主怜悯', authorName: '同工', authorId: 'u2',
  isAnonymous: false, createdAt: Date.now(), intercessions: 3,
  didIntercede: false, hidden: false, canDelete: true,
};
const ROOM_STATE = {
  serverTime: Date.now(), topics: [], shares: [SHARE], presence: [],
  isManager: false, isHost: false, session: null, sessionHistory: [],
};

let host: HTMLDivElement;
let root: Root;
let toasts: string[] = [];

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <PrayerRoomPanel
        roomId="prayer_room"
        meId="u1"
        meName="我"
        meAvatar=""
        fontSize={16}
        showToast={(m: string) => { toasts.push(m); }}
      />,
    );
  });
  await settle();
};
const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
const lastToast = () => toasts[toasts.length - 1] ?? '';
const buttons = () => [...document.querySelectorAll('button')];
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const fail = (reason: string, status?: number) => ({ ok: false, reason, status });

beforeEach(() => {
  toasts = [];
  vi.clearAllMocks();
  fetchRoomMock.mockResolvedValue(ROOM_STATE);
  postShareMock.mockResolvedValue({ ok: true, data: { ok: true, id: 'new-1' } });
  setIntercessionMock.mockResolvedValue({ ok: true, data: { ok: true } });
  deleteShareMock.mockResolvedValue({ ok: true, data: { ok: true } });
  saveTopicsMock.mockResolvedValue({ ok: true, data: { ok: true, topics: [] } });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

/** 打开「写下代祷」并提交一条。 */
const publish = async (text = '求主怜悯我们') => {
  const open = buttons().find(b => /写下代祷|发布代祷|代祷/.test(b.textContent || '') && !/取消/.test(b.textContent || ''));
  await click(open);
  const ta = document.querySelector('textarea') as HTMLTextAreaElement | null;
  if (!ta) throw new Error('没打开写代祷的输入框');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(ta, text); ta.dispatchEvent(new Event('input', { bubbles: true })); });
  const submit = buttons().find(b => /发布|提交/.test(b.textContent || ''));
  await click(submit);
  return ta;
};

describe('发布代祷失败 · 说准原因', () => {
  it('★ 503：说数据服务暂时不可用，不说成连不上', async () => {
    postShareMock.mockResolvedValue(fail('unavailable', 503));
    await mount();
    await publish();
    expect(lastToast()).toContain('数据服务暂时不可用');
    expect(lastToast()).not.toContain('连不上');
    expect(lastToast()).not.toContain('权限');
  });

  it('★ 403：只有这种情况才提权限', async () => {
    postShareMock.mockResolvedValue(fail('forbidden', 403));
    await mount();
    await publish();
    expect(lastToast()).toContain('没有这项操作的权限');
    expect(lastToast()).not.toContain('稍后可重试');
  });

  it('★ 连不上才说连不上', async () => {
    postShareMock.mockResolvedValue(fail('network'));
    await mount();
    await publish();
    expect(lastToast()).toContain('连不上服务器');
  });

  it('★ 失败时代祷内容留在输入框里，可以原样重发', async () => {
    postShareMock.mockResolvedValue(fail('unavailable', 503));
    await mount();
    const ta = await publish('求主保守前线的同工');
    expect(ta.value).toBe('求主保守前线的同工');
    expect(lastToast()).toContain('内容已保留');
  });

  it('★ 能重试的才说可以重试', async () => {
    postShareMock.mockResolvedValue(fail('not-supported', 501));
    await mount();
    await publish();
    expect(lastToast()).not.toContain('可以直接重试');
  });

  it('★ 成功时才说已发布', async () => {
    await mount();
    await publish();
    expect(lastToast()).toContain('已发布');
  });
});

describe('其它写入口 · 失败不含糊、不谎称成功', () => {
  it('★ 加入代祷失败：要说出原因，不能只把数字悄悄退回去', async () => {
    setIntercessionMock.mockResolvedValue(fail('unauthorized', 401));
    await mount();
    const btn = buttons().find(b => /代祷|愿主/.test(b.getAttribute('aria-label') || ''))
      ?? buttons().find(b => /为.*祷告|加入代祷|\d+/.test(b.textContent || ''));
    expect(btn, '没找到「加入代祷」入口').not.toBeUndefined();
    await click(btn);
    expect(setIntercessionMock).toHaveBeenCalled();
    expect(lastToast()).toContain('登录状态已失效');
  });
});
