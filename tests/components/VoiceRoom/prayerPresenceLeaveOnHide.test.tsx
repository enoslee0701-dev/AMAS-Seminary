import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * OPEN_ISSUES #9 · 祷告室那一套 presence（/prayer/heartbeat、/prayer/presence）。
 * 原来切后台时心跳照跑、也不清在线，关掉页面后要等 TTL。与 useRoomPresence 同口径：
 *
 *   隐藏 / pagehide   停心跳 + leavePresence(keepalive)，不调 leaveRoom
 *   回到前台          立刻补心跳
 */

const svc = vi.hoisted(() => ({
  sendHeartbeat: vi.fn(async () => ({ ok: true })),
  leavePresence: vi.fn(async () => ({ ok: true })),
  leaveRoom: vi.fn(async () => ({ ok: true })),
}));

vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>(
    '../../../services/prayerRoomService');
  return {
    ...actual,
    ...svc,
    isPrayerBackendConfigured: () => true,
    joinRoom: async () => ({ ok: true, roomId: 'prayer_room', memberCount: 1 }),
    fetchPrayerRoom: async () => ({
      serverTime: Date.now(), topics: [], shares: [], presence: [],
      isManager: false, isHost: false, session: null, sessionHistory: [],
    }),
  };
});

import PrayerRoomPanel from '../../../components/VoiceRoom/PrayerRoomPanel';

let host: HTMLDivElement;
let root: Root;
let hidden = false;

const settle = async () => {
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const setHidden = async (v: boolean) => {
  hidden = v;
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await settle();
};

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<PrayerRoomPanel roomId="prayer_room" meId="u1" meName="我" meAvatar="" fontSize={16} showToast={() => {}} />);
  });
  await settle();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('#9 祷告室：切走 / 关闭时主动清在线', () => {
  it('★ 页面隐藏 → leavePresence(keepalive)，不解除 membership', async () => {
    await setHidden(true);
    expect(svc.leavePresence).toHaveBeenCalledWith('prayer_room', { keepalive: true });
    expect(svc.leaveRoom).not.toHaveBeenCalled();
  });

  it('★ pagehide → leavePresence(keepalive)', async () => {
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    await settle();
    expect(svc.leavePresence).toHaveBeenCalledWith('prayer_room', { keepalive: true });
  });

  it('回到前台 → 立刻补心跳', async () => {
    await setHidden(true);
    svc.sendHeartbeat.mockClear();
    await setHidden(false);
    expect(svc.sendHeartbeat).toHaveBeenCalledWith('prayer_room');
  });
});
