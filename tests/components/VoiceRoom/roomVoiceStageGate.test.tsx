import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0（V-05）· 语音跟着台上身份走。设计文档 §6.3 规则 2、§7.3。
 *
 *   不在台上：setMic(true) 什么也不做，本机麦克风保持关闭；
 *   台上开着麦 → 被请下麦 / 自己下麦（canPublish 变 false）→ 立即关掉本机麦克风，不等服务器。
 */

const fake = vi.hoisted(() => {
  const t = {
    mic: false,
    setCalls: [] as boolean[],
    subscribe: () => {},
    join: async () => {},
    leave: async () => {},
    setMicEnabled: async (on: boolean) => { t.setCalls.push(on); t.mic = on; },
    isMicEnabled: () => t.mic,
    getParticipants: () => [],
  };
  return t;
});

vi.mock('../../../services/voiceTransport', () => ({
  createVoiceTransport: () => fake,
  isVoiceEnabled: () => true,
  resolveTransportKind: () => 'livekit',
}));

import { useRoomVoice, type RoomVoice } from '../../../components/VoiceRoom/useRoomVoice';

let host: HTMLDivElement;
let root: Root;
let voice: RoomVoice;
const Probe: React.FC<{ canPublish?: boolean }> = ({ canPublish }) => {
  voice = useRoomVoice('r1', 'me', '我', true, canPublish);
  return null;
};
const settle = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
const mount = async (canPublish?: boolean) => {
  host = document.createElement('div');
  root = createRoot(host);
  await act(async () => { root.render(<Probe canPublish={canPublish} />); });
};
const rerender = async (canPublish?: boolean) => {
  await act(async () => { root.render(<Probe canPublish={canPublish} />); });
  await settle();
};

afterEach(() => { act(() => root.unmount()); fake.mic = false; fake.setCalls.length = 0; });

describe('语音跟着台上身份走', () => {
  it('台下（canPublish=false）：开麦请求被拒，本机麦克风不动', async () => {
    await mount(false);
    await act(async () => { await voice.joinVoice(); });
    fake.setCalls.length = 0;
    await act(async () => { await voice.setMic(true); });
    expect(fake.setCalls).toEqual([]);
    expect(voice.micOn).toBe(false);
    await act(async () => { await voice.toggleMic(); });
    expect(fake.mic).toBe(false);
  });

  it('★ 台上开着麦 → 被请下麦：立即关掉本机麦克风', async () => {
    await mount(true);
    await act(async () => { await voice.joinVoice(); });
    await act(async () => { await voice.setMic(true); });
    expect(fake.mic).toBe(true);
    expect(voice.micOn).toBe(true);
    await rerender(false);
    expect(fake.mic).toBe(false);
    expect(voice.micOn).toBe(false);
  });

  it('没接台上状态（undefined）：保持旧行为，可以开麦', async () => {
    await mount(undefined);
    await act(async () => { await voice.joinVoice(); });
    await act(async () => { await voice.setMic(true); });
    expect(fake.mic).toBe(true);
  });
});
