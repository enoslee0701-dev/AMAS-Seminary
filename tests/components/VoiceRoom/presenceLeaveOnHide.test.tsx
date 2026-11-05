import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * OPEN_ISSUES #9：用户关掉 App / 切走后，最多 45s（presence TTL）才从在线名单消失。
 *
 * 不改 TTL（P1-1 明确不重新设计）。改的是：页面隐藏或 pagehide 时**主动清在线**，
 * 用 keepalive 让请求在页面关掉后还能发出去。
 *
 *   隐藏 / pagehide   clearPresence(keepalive)  —— 只清在线，**不解除 membership**
 *   回到前台          立刻补心跳（原有行为），重新在线
 */

const svc = vi.hoisted(() => ({
  joinRoom: vi.fn(async () => ({ ok: true })),
  leaveRoom: vi.fn(async () => ({ ok: true })),
  fetchPresence: vi.fn(async () => ({ presence: [], onlineCount: 0 })),
  sendHeartbeat: vi.fn(async () => ({ ok: true })),
  clearPresence: vi.fn(async () => ({ ok: true })),
}));

vi.mock('../../../services/roomPresenceService', () => ({
  ...svc,
  isRoomBackendConfigured: () => true,
  HEARTBEAT_MS: 1_000_000,
  PRESENCE_POLL_MS: 1_000_000,
}));

import { useRoomPresence } from '../../../components/VoiceRoom/useRoomPresence';

const Probe: React.FC = () => { useRoomPresence('bible_reading'); return null; };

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
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<Probe />); });
  await settle();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('#9 切走 / 关闭时主动清在线', () => {
  it('★ 页面隐藏 → 立刻清在线（keepalive），不解除 membership', async () => {
    await setHidden(true);
    expect(svc.clearPresence).toHaveBeenCalledWith('bible_reading', { keepalive: true });
    expect(svc.leaveRoom).not.toHaveBeenCalled();
  });

  it('★ pagehide（关标签 / 刷新 / 杀进程前最后一个事件）→ 清在线（keepalive）', async () => {
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    await settle();
    expect(svc.clearPresence).toHaveBeenCalledWith('bible_reading', { keepalive: true });
    expect(svc.leaveRoom).not.toHaveBeenCalled();
  });

  it('回到前台 → 立刻补心跳，重新在线', async () => {
    await setHidden(true);
    svc.sendHeartbeat.mockClear();
    await setHidden(false);
    expect(svc.sendHeartbeat).toHaveBeenCalledWith('bible_reading');
  });
});
