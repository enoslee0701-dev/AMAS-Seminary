import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 代祷墙作者名。原来后端只回 user_id（Supabase uuid），前端直接把它当名字：
 * 别人发的非匿名代祷，署名是一串 uuid。现在后端下发 authorName（规范档案名），
 * 前端用它；拿不到就写「弟兄姊妹」—— 任何情况下都不显示 uuid。
 */

const UUID = '4f1c2a9e-0b7d-4c3e-9a51-2d8e6f0a1b23';
let shares: unknown[] = [];

vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>(
    '../../../services/prayerRoomService');
  return {
    ...actual,
    isPrayerBackendConfigured: () => true,
    joinRoom: async () => ({ ok: true, roomId: 'prayer_room', memberCount: 1 }),
    sendHeartbeat: async () => ({ ok: true }),
    leavePresence: async () => ({ ok: true }),
    fetchPrayerRoom: async () => ({
      serverTime: Date.now(), topics: [], shares, presence: [],
      isManager: false, isHost: false, session: null, sessionHistory: [],
    }),
  };
});

import PrayerRoomPanel from '../../../components/VoiceRoom/PrayerRoomPanel';

const share = (extra: object) => ({
  id: 's1', userId: UUID, isAnonymous: false, isMine: false, text: '求主保守', createdAt: Date.now(),
  intercessions: 0, didIntercede: false, ...extra,
});

let host: HTMLDivElement;
let root: Root;
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<PrayerRoomPanel roomId="prayer_room" meId="u1" meName="我" meAvatar="" fontSize={16} showToast={() => {}} />);
  });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('代祷墙作者名', () => {
  it('★ 有 authorName → 显示它，不显示 uuid', async () => {
    shares = [share({ authorName: '小明' })];
    await mount();
    expect(host.textContent).toContain('小明');
    expect(host.textContent).not.toContain(UUID);
  });

  it('★ 老后端没带 authorName → 写「弟兄姊妹」，仍不显示 uuid', async () => {
    shares = [share({})];
    await mount();
    expect(host.textContent).toContain('弟兄姊妹');
    expect(host.textContent).not.toContain(UUID);
  });
});
