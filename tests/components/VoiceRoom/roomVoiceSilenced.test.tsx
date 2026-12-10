import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房第 2 期 · 屏蔽：我屏蔽的人在本机静音。useRoomVoice 连上之后把名单交给 transport，名单变了再交一次。
 */

const fake = vi.hoisted(() => ({
  silenced: [] as string[][],
  subscribe: () => () => {},
  join: async () => {},
  leave: async () => {},
  setMicEnabled: async () => {},
  isMicEnabled: () => false,
  getParticipants: () => [],
  setSilenced(ids: readonly string[]) { fake.silenced.push([...ids]); },
}));

vi.mock('../../../services/voiceTransport', () => ({
  createVoiceTransport: () => fake,
  isVoiceEnabled: () => true,
  resolveTransportKind: () => 'livekit',
}));

import { useRoomVoice, type RoomVoice } from '../../../components/VoiceRoom/useRoomVoice';

let root: Root;
let voice: RoomVoice;
const Probe: React.FC<{ blocked: ReadonlySet<string> }> = ({ blocked }) => {
  voice = useRoomVoice('r1', 'me', '我', true, true, blocked);
  return null;
};
const show = async (blocked: ReadonlySet<string>) => {
  await act(async () => { root.render(<Probe blocked={blocked} />); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};

afterEach(() => { act(() => root.unmount()); fake.silenced.length = 0; });

describe('屏蔽的人在本机静音', () => {
  it('★ 没连上不交；连上交一次；名单变了再交', async () => {
    root = createRoot(document.createElement('div'));
    await show(new Set(['bad']));
    expect(fake.silenced).toEqual([]);
    await act(async () => { await voice.joinVoice(); });
    expect(voice.state).toBe('connected');
    expect(fake.silenced.at(-1)).toEqual(['bad']);
    await show(new Set(['bad', 'bad2']));
    expect(fake.silenced.at(-1)).toEqual(['bad', 'bad2']);
    const n = fake.silenced.length;
    await show(new Set(['bad2', 'bad']));
    expect(fake.silenced.length).toBe(n);
    await show(new Set());
    expect(fake.silenced.at(-1)).toEqual([]);
  });
});
