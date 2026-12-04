import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

/**
 * 房间里只留真的能用的东西（S0-04 / S0-09）。
 *
 * 修之前：一进祷告室就自动连 AI 语音牧师并申请麦克风；内置房间里人人是房主、
 * 能「结束房间」；礼物、文字聊天、禁言、踢人、设管理员都只改自己屏幕，却报成功。
 */

const gemini = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
vi.mock('../../../components/VoiceRoom/useGeminiLive', () => ({
  useGeminiLive: () => ({
    connectToGemini: gemini.connect, disconnectFromGemini: gemini.disconnect,
    isAiConnected: false, isAiSpeaking: false, isAiLoading: false,
    safeSetTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    isMicOnRef: { current: false },
  }),
}));
vi.mock('../../../services/scriptureService', () => ({ loadScripture: async () => ['假经文'] }));
vi.mock('../../../services/roomPresenceService', () => ({
  isRoomBackendConfigured: () => true,
  joinRoom: async () => ({ ok: true, roomId: 'r', memberCount: 2 }),
  leaveRoom: async () => ({ ok: true }),
  leavePresence: async () => ({ ok: true }),
  fetchPresence: async () => ({ presence: [
    { userId: 'u-1', name: '甲', role: 'member' },
    { userId: 'u-2', name: '乙', role: 'member' },
  ] }),
  sendHeartbeat: async () => ({ ok: true }),
  clearPresence: () => {},
  HEARTBEAT_MS: 1_000_000,
  PRESENCE_POLL_MS: 1_000_000,
}));
vi.mock('../../../services/roomReadingService', () => ({
  isReadingBackendConfigured: () => false,
  fetchReadingPosition: async () => ({ ok: false, code: 'NETWORK' }),
  publishReadingPosition: async () => ({ ok: false, code: 'NETWORK' }),
  formatLocation: () => '',
  READING_POLL_MS: 1_000_000,
}));

import { VoiceRoomOverlay } from '../../../components/VoiceRoom/VoiceRoomOverlay';
import { THEME_CONFIGS } from '../../../components/VoiceRoom/constants';
import type { RoomType } from '../../../components/VoiceRoom/types';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const ended = vi.fn();
const left = vi.fn();

const settle = async () => {
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
};

const mount = async (type: RoomType, extra: Record<string, unknown> = {}) => {
  setScopedIdentity('u-1');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const props = {
    activeVoiceRoom: { id: `${type}_room`, type, label: THEME_CONFIGS[type].label, icon: THEME_CONFIGS[type].icon,
      bg: 'bg-slate-50', color: 'text-slate-500', desc: '', action: 'voice', ...extra },
    isRoomMinimized: false, setIsRoomMinimized: () => {}, setActiveVoiceRoom: left,
    isMicOn: false, setIsMicOn: () => {}, showToast: () => {}, contacts: [], conversations: [], initialChats: [],
    onUpdateRoom: () => {}, onShareToFeed: () => {}, onEndRoom: ended, currentUserId: 'u-1',
  };
  await act(async () => { root!.render(React.createElement(VoiceRoomOverlay as never, props as never)); });
  await settle();
};

const text = () => document.body.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll('button')]
  .find(b => (b.getAttribute('aria-label') ?? b.textContent ?? '').replace(/\s/g, '').includes(label)) as HTMLButtonElement | undefined;
const click = async (el?: Element) => {
  expect(el, '找不到要点的元素').toBeTruthy();
  await act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('amas_user', JSON.stringify({ id: 'u-1', name: '甲', email: 'a@example.test', role: 'student' }));
  for (const k of Object.keys(THEME_CONFIGS)) localStorage.setItem(`amas_hide_guide_${k}`, 'true');
  gemini.connect.mockClear(); ended.mockClear(); left.mockClear();
});
afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove(); root = null; host = null;
});

describe('AI 语音牧师', () => {
  it('进祷告室不自动连接，也就不会申请麦克风', async () => {
    await mount('prayer');
    expect(gemini.connect).not.toHaveBeenCalled();
  });
});

describe.each<RoomType>(['bible', 'praise', 'preaching', 'fellowship'])('内置的 %s 房', (type) => {
  it('没有人是房主：只能离开，不能结束，也没有房主菜单', async () => {
    await mount(type);
    await click(button('房间设置') ?? document.querySelector('.pt-safe-top button:last-of-type') ?? undefined);
    expect(text()).not.toContain('结束房间');
    expect(text()).toContain('离开房间');
    expect(button('房间密码')).toBeUndefined();
    await click(button('离开房间'));
    expect(ended).not.toHaveBeenCalled();
    expect(left).toHaveBeenCalledWith(null);
  });

  it('没有只在自己屏幕上生效的礼物、聊天、举手和麦克风', async () => {
    await mount(type);
    expect(button('送出礼物')).toBeUndefined();
    expect(document.querySelector('input[placeholder="输入消息..."]')).toBeNull();
    expect(button('举手')).toBeUndefined();
    expect(button('开麦') ?? button('麦克风')).toBeUndefined();
  });
});

describe('自己建的房间', () => {
  it('创建者是房主，可以改密码、换主题、结束房间', async () => {
    await mount('praise', { id: 'custom-1', isCustom: true, hostId: 'me' });
    await click(button('房间设置') ?? document.querySelector('.pt-safe-top button:last-of-type') ?? undefined);
    expect(button('房间密码')).toBeTruthy();
    expect(button('切换主题')).toBeTruthy();
    await click(button('结束房间'));
    expect(ended).toHaveBeenCalled();
  });
});

describe('房间成员', () => {
  it('点成员看到的是资料，没有「禁言 / 踢出 / 设管」这些不生效的操作', async () => {
    await mount('fellowship', { isCustom: true, hostId: 'me' });
    await click(document.querySelector('button[aria-label="查看全部房间成员"]') ?? undefined);
    const row = [...document.querySelectorAll('button, div.cursor-pointer')].find(e => (e.textContent ?? '').includes('乙'));
    await click(row);
    expect(text()).not.toMatch(/禁言|踢出|设管|中国, 香港|加好友/);
  });
});
