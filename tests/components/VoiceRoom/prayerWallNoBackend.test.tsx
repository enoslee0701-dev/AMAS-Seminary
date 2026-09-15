import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * C-006 · 没配后端地址时，代祷墙不许说「还没有人分享代祷」。
 *
 * `PrayerRoomPanel` 在 `backend === false` 时直接 `setLoaded(true)`，于是代祷墙写着
 * 「还没有人分享代祷。第一个说出来的，往往最需要勇气。」—— 这个版本根本没有问过服务器，
 * 发布入口也是禁用的，却鼓励人去当第一个。同一面板的成员区早就如实说了
 * 「成员在线状态需要连接服务器，当前未配置后端地址。」，代祷墙要跟它一致。
 *
 * 服务层整块替掉，isPrayerBackendConfigured 恒为 false；不连后端。
 */

const fetchRoomMock = vi.fn();
vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>(
    '../../../services/prayerRoomService');
  return {
    ...actual,
    isPrayerBackendConfigured: () => false,
    fetchPrayerRoom: (...a: unknown[]) => fetchRoomMock(...a),
  };
});

import PrayerRoomPanel from '../../../components/VoiceRoom/PrayerRoomPanel';

let host: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('C-006 · 未配置后端的代祷墙', () => {
  it('★ 不说「还没有人分享」，也不鼓励当第一个；如实说需要连接服务器', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(<PrayerRoomPanel roomId="prayer_room" meId="u1" meName="我" meAvatar="" fontSize={16} showToast={() => {}} />);
    });
    await act(async () => { await Promise.resolve(); });
    const text = host.textContent || '';
    expect(text).not.toContain('还没有人分享代祷');
    expect(text).not.toContain('第一个说出来的');
    expect(text).toContain('代祷墙需要连接服务器，当前未配置后端地址。');
    expect(text).not.toContain('重新加载代祷墙');
    expect(fetchRoomMock).not.toHaveBeenCalled();
  });
});
