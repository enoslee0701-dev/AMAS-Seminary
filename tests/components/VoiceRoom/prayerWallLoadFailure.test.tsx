import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 代祷墙的空状态、读取失败与重试入口 —— T-018。
 *
 * ## 缺口
 *
 * `PrayerRoomPanel` 的 `refresh()` 是这么写的：
 *
 * ```ts
 * const s = await fetchPrayerRoom(roomId);
 * if (s) setServer(s);
 * setLoaded(true);          // 读成功、读失败都走到这里
 * ```
 *
 * 读失败时 `server.shares` 还是初始的空数组、`loaded` 又是 true，于是代祷墙写着
 *
 * > 还没有人分享代祷。第一个说出来的，往往最需要勇气。
 *
 * —— 服务端根本没答复，界面却替它断言「墙是空的」，还鼓励人去当第一个。
 * 同时也**没有重试入口**：只能干等后台轮询。已经显示着上一轮内容时再刷新失败，
 * 界面也不说那是旧的。
 *
 * ## 合同
 *
 * ```
 * 服务端真答复了空墙     还没有人分享代祷 + 鼓励语；不给重试
 * 读失败、手上没有内容   说没加载出来；给「重新加载代祷墙」；不许说「还没有人分享」
 * 读失败、手上有旧内容   旧内容留着，标明是上次取到的；给「重新加载代祷墙」
 * 重试成功               提示消失，换成服务端那份
 * ```
 *
 * 服务层整块替掉，不连后端、不碰真实身份。
 */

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
  };
});

import PrayerRoomPanel from '../../../components/VoiceRoom/PrayerRoomPanel';

const SHARE = {
  id: 'share-1', text: '求主医治我母亲', authorName: '同工', authorId: 'u2',
  isAnonymous: false, createdAt: Date.now(), intercessions: 3,
  didIntercede: false, hidden: false, canDelete: false,
};
const state = (shares: unknown[]) => ({
  serverTime: Date.now(), topics: [], shares, presence: [],
  isManager: false, isHost: false, session: null, sessionHistory: [],
});

const EMPTY_CLAIM = '还没有人分享代祷';
const ENCOURAGE = '第一个说出来的';
const RETRY = '重新加载代祷墙';

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <PrayerRoomPanel roomId="prayer_room" meId="u1" meName="我" meAvatar="" fontSize={16} showToast={() => {}} />,
    );
  });
  await settle();
};
const text = () => host.textContent || '';
const retryButton = () => [...host.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === RETRY);
const click = async (el: Element | undefined) => {
  if (!el) throw new Error(`找不到「${RETRY}」按钮`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('空数据：服务端真答复了空墙', () => {
  it('☐ 说还没有人分享，并给鼓励语；不给重试', async () => {
    fetchRoomMock.mockResolvedValue(state([]));
    await mount();
    expect(text()).toContain(EMPTY_CLAIM);
    expect(text()).toContain(ENCOURAGE);
    expect(retryButton()).toBeUndefined();
  });
});

describe('错误：读失败、手上没有内容', () => {
  it('★ 不许说「还没有人分享代祷」，要说没加载出来', async () => {
    fetchRoomMock.mockResolvedValue(null);
    await mount();
    expect(fetchRoomMock).toHaveBeenCalled();
    expect(text()).not.toContain(EMPTY_CLAIM);
    expect(text()).not.toContain(ENCOURAGE);
    expect(text()).toContain('代祷墙没有加载出来');
  });

  it('★ 给重试入口；重试成功后换成服务端那份，提示消失', async () => {
    fetchRoomMock.mockResolvedValue(null);
    await mount();
    const calls = fetchRoomMock.mock.calls.length;

    fetchRoomMock.mockResolvedValue(state([SHARE]));
    await click(retryButton());

    expect(fetchRoomMock.mock.calls.length).toBe(calls + 1);
    expect(text()).toContain('求主医治我母亲');
    expect(text()).not.toContain('代祷墙没有加载出来');
    expect(retryButton()).toBeUndefined();
  });

  it('★ 重试又失败：提示与入口都还在', async () => {
    fetchRoomMock.mockResolvedValue(null);
    await mount();
    await click(retryButton());
    expect(text()).toContain('代祷墙没有加载出来');
    expect(retryButton()).toBeDefined();
  });
});

describe('错误：读失败、手上有上一轮的内容', () => {
  it('★ 旧内容留着，但标明是上次取到的，并给重试入口', async () => {
    fetchRoomMock.mockResolvedValue(state([SHARE]));
    await mount();
    expect(text()).toContain('求主医治我母亲');
    expect(retryButton()).toBeUndefined();

    fetchRoomMock.mockResolvedValue(null);
    /* 重新可见会触发一次全量刷新 —— 比等轮询稳，也不用假定时器 */
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();

    expect(text()).toContain('求主医治我母亲');
    expect(text()).toContain('上次取到的');
    expect(retryButton()).toBeDefined();
  });
});

describe('静态检查：三条分支都在源码里，且各守各的条件', () => {
  const SRC = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../components/VoiceRoom/PrayerRoomPanel.tsx'),
    'utf8',
  );
  const wall = SRC.slice(SRC.indexOf('5. 代祷墙'), SRC.indexOf('server.shares.map('));

  it('☐ refresh() 读失败时记下失败，读成功时清掉', () => {
    const refresh = SRC.slice(SRC.indexOf('const refresh = useCallback'), SRC.indexOf('}, [roomId]);'));
    expect(refresh).toMatch(/setLoadFailed\(false\)/);
    expect(refresh).toMatch(/setLoadFailed\(true\)/);
  });

  it('☐ 代祷墙：「还没有人分享」只出现在未失败的分支里；失败分支有重试按钮并调 refresh', () => {
    /* 定位渲染出来的字面量，而不是注释里提到的同一句话 */
    const claimLiteral = `'${EMPTY_CLAIM}。'`;
    expect(wall).toContain(claimLiteral);
    expect(wall).toContain('代祷墙没有加载出来');
    expect(wall).toContain(RETRY);
    expect(wall).toMatch(/onClick=\{\(\) => \{ void refresh\(\); \}\}/);
    const failedAt = wall.indexOf('loaded && loadFailed ?');
    expect(failedAt, '空状态要先判断是不是读失败').toBeGreaterThanOrEqual(0);
    expect(wall.indexOf(claimLiteral)).toBeGreaterThan(failedAt);
  });
});
