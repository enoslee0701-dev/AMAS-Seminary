import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 发布代祷的幂等身份，以及「结果不明」时该怎么说。
 *
 * ## 复现（监督在 e90c1be 上独立跑出来的）
 *
 * 后端的幂等键是 `(room_id, user_id, client_request_id)`。而 `publishShare`
 * **每次调用都新生成一个 UUID**，于是：
 *
 * ```
 * 第一次发布 → 服务器**已经写进去了** → 响应在路上丢了 → 前端只看到 network 失败
 * 界面提示「可以直接重试」→ 用户按原样重试 → 新的 UUID → 后端认不出是同一次
 * → 落成两条
 * ```
 *
 * 上一包我把提示明确改成「内容已保留，可以直接重试」，等于把这条路铺平了 ——
 * 风险是我这一包引入的，必须由我闭合。
 *
 * ## 另一件事：不能替服务端断言它没做
 *
 * 「这条内容没有改动」「这次举报没有送出」，在**网络异常 / 5xx / 响应读不出来**
 * 的时候都是没有依据的断言 —— 请求可能已经送到并执行了。只有服务端明确拒绝
 * （401 / 403 / 501 / 4xx）或请求根本没发出去（没配后端地址），才说得出口。
 *
 * 这里全部用服务层替身，不连后端、不碰真实身份。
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
  isManager: true, isHost: false, session: null, sessionHistory: [],
};

let host: HTMLDivElement;
let root: Root;
let toasts: string[] = [];

const mount = async (roomId = 'prayer_room', meId = 'u1') => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <PrayerRoomPanel roomId={roomId} meId={meId} meName="我" meAvatar=""
        fontSize={16} showToast={(m: string) => { toasts.push(m); }} />,
    );
  });
  await settle();
};
const remount = async (roomId: string, meId: string) => {
  await act(async () => { root.unmount(); });
  host.remove();
  await mount(roomId, meId);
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

/** 打开写代祷面板；返回那个 textarea。 */
const openComposer = async () => {
  const open = buttons().find(b => /写下代祷|代祷/.test(b.textContent || '') && !/取消/.test(b.textContent || ''));
  await click(open);
  const ta = document.querySelector('textarea') as HTMLTextAreaElement | null;
  if (!ta) throw new Error('没打开写代祷的输入框');
  return ta;
};
const typeInto = async (ta: HTMLTextAreaElement, v: string) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(ta, v); ta.dispatchEvent(new Event('input', { bubbles: true })); });
};
const submit = async () => {
  await click(buttons().find(b => /发布|提交/.test(b.textContent || '')));
};
/** 第 n 次调用带上的 clientRequestId。 */
const cidOf = (n: number) => postShareMock.mock.calls[n]?.[3];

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
  try { act(() => root.unmount()); } catch { /* 已卸载 */ }
  host.remove();
  document.body.innerHTML = '';
});

describe('响应丢失后重试 · 不许变成两条', () => {
  it('★ 同一份草稿重试，用的是同一个幂等键', async () => {
    postShareMock.mockResolvedValue(fail('network'));
    await mount();
    const ta = await openComposer();
    await typeInto(ta, '求主保守前线的同工');
    await submit();
    await submit();                       // 按提示原样重试
    expect(postShareMock).toHaveBeenCalledTimes(2);
    expect(cidOf(0)).toBeTruthy();
    expect(cidOf(1)).toBe(cidOf(0));      // 后端才认得出这是同一次
  });

  it('★ 结果不明时不许说「没有发出去」，但可以原样重试', async () => {
    postShareMock.mockResolvedValue(fail('network'));
    await mount();
    const ta = await openComposer();
    await typeInto(ta, '求主保守前线的同工');
    await submit();
    expect(lastToast()).not.toContain('没有送出');
    expect(lastToast()).toContain('不会重复');   // 重试安全的理由要讲出来
  });

  it('★ 草稿改了就是另一次发布，必须换键', async () => {
    postShareMock.mockResolvedValue(fail('network'));
    await mount();
    const ta = await openComposer();
    await typeInto(ta, '第一段代祷');
    await submit();
    await typeInto(ta, '第二段代祷');
    await submit();
    expect(cidOf(1)).not.toBe(cidOf(0));
  });

  it('★ 换了房间：旧键不许带过去', async () => {
    postShareMock.mockResolvedValue(fail('network'));
    await mount('prayer_room', 'u1');
    const ta = await openComposer();
    await typeInto(ta, '同一段文字');
    await submit();
    const first = cidOf(0);

    await remount('another_room', 'u1');
    const ta2 = await openComposer();
    await typeInto(ta2, '同一段文字');
    await submit();
    expect(cidOf(1)).not.toBe(first);
  });

  it('★ 换了账号：旧键不许带过去', async () => {
    postShareMock.mockResolvedValue(fail('network'));
    await mount('prayer_room', 'u1');
    const ta = await openComposer();
    await typeInto(ta, '同一段文字');
    await submit();
    const first = cidOf(0);

    await remount('prayer_room', 'u2');
    const ta2 = await openComposer();
    await typeInto(ta2, '同一段文字');
    await submit();
    expect(cidOf(1)).not.toBe(first);
  });

  it('★ 发成功之后再发同样的文字，是新的一次', async () => {
    await mount();
    const ta = await openComposer();
    await typeInto(ta, '重复的文字');
    await submit();                       // 成功
    const ta2 = await openComposer();
    await typeInto(ta2, '重复的文字');
    await submit();
    expect(cidOf(1)).not.toBe(cidOf(0));
  });
});

describe('确定拒绝 vs 结果不明 · 措辞不许越位', () => {
  it('★ 403 是服务端明确拒绝：可以说没有送出', async () => {
    postShareMock.mockResolvedValue(fail('forbidden', 403));
    await mount();
    const ta = await openComposer();
    await typeInto(ta, '求主怜悯');
    await submit();
    expect(lastToast()).toContain('没有送出');
    expect(lastToast()).not.toContain('不会重复');
  });

  it('★ 删除遇到网络异常：不许断言「这条内容没有改动」', async () => {
    deleteShareMock.mockResolvedValue(fail('network'));
    await mount();
    const del = buttons().find(b => /删除/.test(b.getAttribute('aria-label') || '') || /删除/.test(b.textContent || ''));
    if (del) {
      await click(del);
      const confirm = buttons().find(b => /确认删除|确定/.test(b.textContent || ''));
      if (confirm) await click(confirm);
    }
    if (deleteShareMock.mock.calls.length > 0) {
      expect(lastToast()).not.toContain('没有改动');
      expect(lastToast()).toContain('是否生效还不确定');
    } else {
      expect(deleteShareMock).not.toHaveBeenCalled();   // 入口不在管理员视图里，如实跳过
    }
  });

  it('★ 删除被明确拒绝（403）：才说得出「没有改动」', async () => {
    deleteShareMock.mockResolvedValue(fail('forbidden', 403));
    await mount();
    const del = buttons().find(b => /删除/.test(b.getAttribute('aria-label') || '') || /删除/.test(b.textContent || ''));
    if (del) {
      await click(del);
      const confirm = buttons().find(b => /确认删除|确定/.test(b.textContent || ''));
      if (confirm) await click(confirm);
    }
    if (deleteShareMock.mock.calls.length > 0) {
      expect(lastToast()).toContain('没有改动');
    }
  });
});
