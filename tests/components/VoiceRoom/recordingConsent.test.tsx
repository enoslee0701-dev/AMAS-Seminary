import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * §8 录音同意（P2-12）：
 *   主持在「管理台上」打开 / 关掉「允许讲员录自己的讲道」（只在讲道室出现）
 *   有人在录时，被邀请上麦的人在「上麦」前再看到一次提示
 */

import HostStageSheet from '../../../components/VoiceRoom/stage/HostStageSheet';
import StageControls from '../../../components/VoiceRoom/stage/StageControls';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { RoomVoice } from '../../../components/VoiceRoom/useRoomVoice';
import type { StageView } from '../../../services/stageService';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };
const render = async (el: React.ReactElement) => {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  await act(async () => { root!.render(el); });
  await settle();
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === label) as HTMLButtonElement | undefined;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
});

const view = (over: { allowed?: boolean; enabled?: boolean; recording?: { userId: string; since: number } | null; invite?: boolean; isManager?: boolean } = {}): StageView => ({
  stage: {
    roomId: 'r1', revision: 3, config: { micMode: 'invite', seatCount: 4, speakSeconds: null },
    seats: [{ index: 0, userId: null, locked: false, muted: true }], queue: [], invites: [], timer: null,
    recording: over.recording ?? null, recordingAllowed: over.allowed ?? false, recordingEnabled: over.enabled ?? true, serverNow: 0,
  },
  me: {
    userId: 'me', isManager: over.isManager ?? true, seat: null, muted: true, queuePosition: null,
    invite: over.invite ? { seat: null, expiresAt: Date.now() + 30_000 } : null, canPublish: false, removed: false,
  },
});
const stageOf = (v: StageView, send = vi.fn(async () => ({ ok: true as const, view: v }))): RoomStage =>
  ({ status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}), send }) as unknown as RoomStage;
const voice = { state: 'idle', available: false, micOn: false, setMic: vi.fn(async () => {}), joinVoice: vi.fn(async () => {}) } as unknown as RoomVoice;

describe('主持开关', () => {
  it('★ 讲道室才有；点了发 allow_recording（开 / 关）', async () => {
    const send = vi.fn(async () => ({ ok: true as const, view: view() }));
    await render(<HostStageSheet stage={stageOf(view(), send)} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="preaching" />);
    const sw = btn('允许讲员录自己的讲道')!;
    expect(sw.getAttribute('aria-pressed')).toBe('false');
    expect(text()).toContain('全房都会看到「正在录制」');
    await act(async () => { sw.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(send).toHaveBeenCalledWith({ type: 'allow_recording', on: true }, { withRevision: false });

    act(() => root!.unmount()); root = null;
    const send2 = vi.fn(async () => ({ ok: true as const, view: view() }));
    await render(<HostStageSheet stage={stageOf(view({ allowed: true }), send2)} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="preaching" />);
    expect(btn('允许讲员录自己的讲道')!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { btn('允许讲员录自己的讲道')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(send2).toHaveBeenCalledWith({ type: 'allow_recording', on: false }, { withRevision: false });

    act(() => root!.unmount()); root = null;
    await render(<HostStageSheet stage={stageOf(view())} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="fellowship" />);
    expect(btn('允许讲员录自己的讲道')).toBeUndefined();
  });

  it('★ 服务器没开通讲员自录（默认）→ 讲道室也没有这个开关', async () => {
    await render(<HostStageSheet stage={stageOf(view({ enabled: false }))} people={new Map()} online={[]} showToast={() => {}} onClose={() => {}} theme="preaching" />);
    expect(btn('允许讲员录自己的讲道')).toBeUndefined();
  });
});

describe('上麦前再提示', () => {
  it('★ 有人在录：被邀请的人在「上麦」旁看到提示；没人在录不提示', async () => {
    await render(<StageControls stage={stageOf(view({ invite: true, isManager: false, recording: { userId: 'spk', since: 0 } }))} voice={voice} showToast={() => {}} onOpenManage={() => {}} />);
    expect(btn('上麦')).toBeDefined();
    expect(text()).toContain('台上正在录音：讲员在录自己的讲道，你上麦说话可能被讲员那边的麦克风录进去。');
    act(() => root!.unmount()); root = null;
    await render(<StageControls stage={stageOf(view({ invite: true, isManager: false }))} voice={voice} showToast={() => {}} onOpenManage={() => {}} />);
    expect(text()).not.toContain('台上正在录音');
  });
});
