import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * P1-3 交通室分享墙（FellowshipShareWall）。
 *
 * 复用祷告室的分享接口（按 roomId 分区）；这里只验前端合同：
 *   没配后端 / 没 join / 加载失败 / 真空墙 各说各的
 *   发布带稳定幂等键，结果不明时原样重试同一个键
 *   作者名只用 authorName，不显示 uuid；匿名不署名
 *   删除只给作者，隐藏只给 manager，举报给其他人
 */

const svc = vi.hoisted(() => ({
  configured: true,
  fetchPrayerRoom: vi.fn(),
  postPrayerShare: vi.fn(),
  deletePrayerShare: vi.fn(async (..._a: unknown[]) => ({ ok: true, data: { ok: true } })),
  setIntercession: vi.fn(async (..._a: unknown[]) => ({ ok: true, data: { ok: true, intercessions: 1, didIntercede: true } })),
  reportShare: vi.fn(async (..._a: unknown[]) => ({ ok: true, data: { ok: true, created: true } })),
  setShareHidden: vi.fn(async (..._a: unknown[]) => ({ ok: true, data: { ok: true, hidden: true } })),
}));

vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>(
    '../../../services/prayerRoomService');
  return {
    ...actual,
    isPrayerBackendConfigured: () => svc.configured,
    fetchPrayerRoom: (...a: unknown[]) => svc.fetchPrayerRoom(...a),
    postPrayerShare: (...a: unknown[]) => svc.postPrayerShare(...a),
    deletePrayerShare: (...a: unknown[]) => svc.deletePrayerShare(...a),
    setIntercession: (...a: unknown[]) => svc.setIntercession(...a),
    reportShare: (...a: unknown[]) => svc.reportShare(...a),
    setShareHidden: (...a: unknown[]) => svc.setShareHidden(...a),
  };
});

import FellowshipShareWall from '../../../components/VoiceRoom/FellowshipShareWall';

const UUID = '9b2f6c1e-3d4a-4b5c-8e7f-0a1b2c3d4e5f';
const ROOM = 'fellowship_room';
const share = (extra: object = {}) => ({
  id: 's1', userId: UUID, authorName: '小李', isAnonymous: false, isMine: false,
  text: '这周找到工作了，感谢主', createdAt: Date.now(), intercessions: 0, didIntercede: false, ...extra,
});
const state = (shares: unknown[], isManager = false) => ({
  serverTime: Date.now(), topics: [], shares, presence: [], isManager, isHost: false,
});

let host: HTMLDivElement;
let root: Root;
const toast = vi.fn();

const settle = async () => {
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const mount = async (ready = true) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<FellowshipShareWall roomId={ROOM} ready={ready} showToast={toast} />); });
  await settle();
};
const text = () => host.textContent || '';
const btn = (label: string) => [...host.querySelectorAll('button')]
  .find(b => b.getAttribute('aria-label') === label || (b.textContent || '').trim() === label);
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const type = async (value: string) => {
  const ta = host.querySelector('textarea')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(ta, value); ta.dispatchEvent(new Event('input', { bubbles: true })); });
};

beforeEach(() => {
  vi.clearAllMocks();
  svc.configured = true;
  svc.fetchPrayerRoom.mockResolvedValue(state([]));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('状态各说各的', () => {
  it('没配后端：说明原因，不请求', async () => {
    svc.configured = false;
    await mount();
    expect(text()).toContain('当前未配置后端地址');
    expect(svc.fetchPrayerRoom).not.toHaveBeenCalled();
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('还没 join：不读（读了也是 403）', async () => {
    await mount(false);
    expect(svc.fetchPrayerRoom).not.toHaveBeenCalled();
  });

  it('服务端真答复了空墙：说还没有人分享，不给重试', async () => {
    await mount();
    expect(svc.fetchPrayerRoom).toHaveBeenCalledWith(ROOM);
    expect(text()).toContain('还没有人分享');
    expect(btn('重新加载分享墙')).toBeUndefined();
  });

  it('★ 读失败、手上没内容：不许说「还没有人分享」，给重试；重试成功后显示服务端那份', async () => {
    svc.fetchPrayerRoom.mockResolvedValueOnce(null);
    await mount();
    expect(text()).not.toContain('还没有人分享');
    expect(text()).toContain('没有加载出来');
    svc.fetchPrayerRoom.mockResolvedValueOnce(state([share()]));
    await click(btn('重新加载分享墙'));
    expect(text()).toContain('这周找到工作了');
    expect(text()).not.toContain('没有加载出来');
  });
});

describe('署名', () => {
  it('★ 用 authorName，不显示 uuid；匿名写「一位弟兄姊妹」；自己写「我」', async () => {
    svc.fetchPrayerRoom.mockResolvedValue(state([
      share(),
      share({ id: 's2', userId: null, authorName: null, isAnonymous: true, text: '匿名的' }),
      share({ id: 's3', isMine: true, text: '我的' }),
    ]));
    await mount();
    expect(text()).toContain('小李');
    expect(text()).toContain('一位弟兄姊妹');
    expect(text()).toContain('我');
    expect(text()).not.toContain(UUID);
  });
});

describe('发布', () => {
  it('★ 结果不明时原样重试用同一个幂等键；成功后清空并刷新', async () => {
    svc.postPrayerShare
      .mockResolvedValueOnce({ ok: false, reason: 'network' })
      .mockResolvedValueOnce({ ok: true, data: { ok: true, id: 'new' } });
    await mount();
    await type('感恩的一周');
    await click(btn('发布'));
    expect(toast.mock.calls.at(-1)?.[0]).toContain('原样重试不会重复');
    expect(host.querySelector('textarea')!.value).toBe('感恩的一周');
    await click(btn('发布'));
    const [a, b] = svc.postPrayerShare.mock.calls;
    expect(a.slice(0, 3)).toEqual([ROOM, '感恩的一周', false]);
    expect(b[3]).toBe(a[3]);
    expect(host.querySelector('textarea')!.value).toBe('');
    expect(svc.fetchPrayerRoom.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('匿名发布：isAnonymous=true', async () => {
    svc.postPrayerShare.mockResolvedValue({ ok: true, data: { ok: true, id: 'new' } });
    await mount();
    await type('不想署名');
    await click(btn('匿名发布'));
    await click(btn('发布'));
    expect(svc.postPrayerShare.mock.calls[0][2]).toBe(true);
  });
});

describe('治理入口按身份给', () => {
  it('★ 删除只给作者；举报给别人；隐藏只给 manager', async () => {
    svc.fetchPrayerRoom.mockResolvedValue(state([share({ isMine: true })]));
    await mount();
    expect(btn('删除')).toBeDefined();
    expect(btn('举报')).toBeUndefined();
    expect(btn('隐藏')).toBeUndefined();
    await click(btn('删除'));
    expect(svc.deletePrayerShare).toHaveBeenCalledWith(ROOM, 's1');
  });

  it('manager 看到隐藏；别人的帖可以举报并选原因', async () => {
    svc.fetchPrayerRoom.mockResolvedValue(state([share()], true));
    await mount();
    await click(btn('隐藏'));
    expect(svc.setShareHidden).toHaveBeenCalledWith(ROOM, 's1', true, '管理员处理');
    await click(btn('举报'));
    await click(btn('广告或刷屏'));
    expect(svc.reportShare).toHaveBeenCalledWith(ROOM, 's1', 'spam');
  });

  it('为此代祷：调 intercede 后刷新', async () => {
    svc.fetchPrayerRoom.mockResolvedValue(state([share()]));
    await mount();
    await click(btn('为此代祷'));
    expect(svc.setIntercession).toHaveBeenCalledWith(ROOM, 's1', true);
  });
});
