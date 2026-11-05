import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * OPEN_ISSUES #10 / PRAYER_ROOM_BACKLOG B-1：语音能力在进房时就知道。
 *
 * 原来：前端只看 env（VITE_VOICE_TRANSPORT），后端没配 LiveKit 时
 * 「加入语音」先出现 → 点击 → token 503 → 入口消失。
 * 现在：join 响应带 `voiceCapability: { available }`，
 * false 就从第一屏起不显示入口，也不去申请 token。
 */

let joinCap: { available: boolean } | undefined;
const createTransportMock = vi.fn();

vi.mock('../../../services/voiceTransport', async () => {
  const actual = await vi.importActual<typeof import('../../../services/voiceTransport')>(
    '../../../services/voiceTransport');
  return {
    ...actual,
    isVoiceEnabled: () => true,
    resolveTransportKind: () => 'livekit',
    createVoiceTransport: (...a: unknown[]) => createTransportMock(...a),
  };
});

vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>(
    '../../../services/prayerRoomService');
  return {
    ...actual,
    isPrayerBackendConfigured: () => true,
    joinRoom: async () => ({ ok: true, roomId: 'prayer_room', memberCount: 1,
      ...(joinCap ? { voiceCapability: joinCap } : {}) }),
    leaveRoom: async () => ({ ok: true, roomId: 'prayer_room' }),
    sendHeartbeat: async () => ({ ok: true }),
    leavePresence: async () => ({ ok: true }),
    fetchPrayerRoom: async () => ({
      serverTime: Date.now(), topics: [], shares: [], presence: [],
      isManager: false, isHost: false, session: null, sessionHistory: [],
    }),
  };
});

import PrayerRoomPanel from '../../../components/VoiceRoom/PrayerRoomPanel';

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<PrayerRoomPanel roomId="prayer_room" meId="u1" meName="我" meAvatar="" fontSize={16} showToast={() => {}} />);
  });
  await settle();
};
const joinVoiceButton = () => [...host.querySelectorAll('button')]
  .find(b => (b.textContent || '').includes('加入语音'));

beforeEach(() => {
  joinCap = undefined;
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('B-1 进房即知语音能力', () => {
  it('★ 服务端说 available:false → 不显示「加入语音」，也不建 transport', async () => {
    joinCap = { available: false };
    await mount();
    expect(joinVoiceButton()).toBeUndefined();
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('服务端说 available:true → 照常显示入口', async () => {
    joinCap = { available: true };
    await mount();
    expect(joinVoiceButton()).toBeDefined();
  });

  it('老后端没带 voiceCapability → 维持原行为（看 env），不因缺字段而隐藏', async () => {
    await mount();
    expect(joinVoiceButton()).toBeDefined();
  });
});
