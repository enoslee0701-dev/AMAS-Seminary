import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 讲员自录（语音房第 2 期，§5.5 P1；Enos 决定 3）。
 *
 *   入口：讲道室、坐在麦位上、不是安全模式、这台设备存得了文件、没人在录 → 才有「录我自己的讲道」
 *         P2-12（§8 录音必须主持开启）：还要主持打开了「允许讲员自录」；主持自己不用开
 *   开始：先说清楚四件事 → 服务器记下「正在录」→ 本机开始录（语音连着就用正在发布的那条音轨）
 *         本机开不了麦 → 告诉服务器结束，说明没录
 *   全房：都看到「某某正在录制自己的讲道」；主持能请停
 *   结束：本人「停止并保存」→ 存文件 → 告诉服务器；服务器先结束了（下麦 / 主持请停）→ 本机也停并交给讲员保存
 *   没存下来（取消分享）→ 留着「保存录音」再存一次
 */

import SelfRecording, { recordingFileName } from '../../../components/VoiceRoom/stage/SelfRecording';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { StageView } from '../../../services/stageService';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };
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
const click = async (el: Element | undefined) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  vi.clearAllMocks();
});

const view = (over: { seat?: number | null; recording?: { userId: string; since: number } | null; isManager?: boolean; me?: string; allowed?: boolean; enabled?: boolean } = {}): StageView => ({
  stage: {
    roomId: 'r1', revision: 1, config: { micMode: 'invite', seatCount: 4, speakSeconds: null },
    seats: [], queue: [], invites: [], timer: null, recording: over.recording ?? null,
    recordingAllowed: over.allowed ?? true, recordingEnabled: over.enabled ?? true, serverNow: 0,
  },
  me: {
    userId: over.me ?? 'me', isManager: over.isManager ?? false, seat: over.seat === undefined ? 1 : over.seat,
    muted: false, queuePosition: null, invite: null, canPublish: true, removed: false,
  },
});
const stageOf = (v: StageView, send = vi.fn(async () => ({ ok: true as const, view: v }))): RoomStage =>
  ({ status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}), send }) as unknown as RoomStage;
const people = new Map([['spk', { name: '王讲员', avatar: null }]]);
const fakeRecorder = (opts: { failStart?: boolean } = {}) => {
  const r = {
    start: vi.fn(async (_s?: MediaStream) => { if (opts.failStart) throw new Error('denied'); }),
    stop: vi.fn(async () => ({ blob: new Blob(['x'], { type: 'audio/webm' }), durationMs: 1000, sizeBytes: 1, mimeType: 'audio/webm' })),
    cancel: vi.fn(),
  };
  return r;
};
const base = {
  people, theme: 'preaching' as const, safety: false, canSave: () => true,
};

describe('入口', () => {
  it('★ 讲道室、在麦上、能存文件、没人在录 → 有入口；否则没有', async () => {
    const toast = vi.fn();
    await render(<SelfRecording {...base} stage={stageOf(view())} showToast={toast} />);
    expect(btn('录我自己的讲道')).toBeDefined();
    await render(<SelfRecording {...base} stage={stageOf(view({ seat: null }))} showToast={toast} />);
    expect(btn('录我自己的讲道')).toBeUndefined();
    await render(<SelfRecording {...base} theme="fellowship" stage={stageOf(view())} showToast={toast} />);
    expect(btn('录我自己的讲道')).toBeUndefined();
    await render(<SelfRecording {...base} safety stage={stageOf(view())} showToast={toast} />);
    expect(btn('录我自己的讲道')).toBeUndefined();
    await render(<SelfRecording {...base} canSave={() => false} stage={stageOf(view())} showToast={toast} />);
    expect(btn('录我自己的讲道')).toBeUndefined();
  });

  it('★ 服务器没开通讲员自录（默认，12-10 决定「不用做」）→ 谁都没有入口', async () => {
    await render(<SelfRecording {...base} stage={stageOf(view({ enabled: false, isManager: true }))} showToast={() => {}} />);
    expect(btn('录我自己的讲道')).toBeUndefined();
  });

  it('★ P2-12 主持没开「允许讲员自录」→ 台上的人没有入口；主持自己有', async () => {
    await render(<SelfRecording {...base} stage={stageOf(view({ allowed: false }))} showToast={() => {}} />);
    expect(btn('录我自己的讲道')).toBeUndefined();
    await render(<SelfRecording {...base} stage={stageOf(view({ allowed: false, isManager: true }))} showToast={() => {}} />);
    expect(btn('录我自己的讲道')).toBeDefined();
  });
});

describe('开始与结束', () => {
  it('★ 先说清楚四件事；开始 → 服务器记下 → 用正在发布的音轨录（不另开麦克风）', async () => {
    const rec = fakeRecorder();
    const send = vi.fn(async () => ({ ok: true as const, view: view() }));
    const track = { kind: 'audio' } as unknown as MediaStreamTrack;
    const Stream = vi.fn(function (this: { tracks: unknown[] }, t: unknown[]) { this.tracks = t; });
    vi.stubGlobal('MediaStream', Stream);
    const toast = vi.fn();
    await render(<SelfRecording {...base} stage={stageOf(view(), send)} getMicTrack={() => track} makeRecorder={() => rec} showToast={toast} />);
    await click(btn('录我自己的讲道'));
    expect(text()).toContain('只录你自己的麦克风；录音只存在你这台设备上，不上传。');
    expect(text()).toContain('全房都会看到');
    expect(text()).toContain('问答前请先停止录音');
    await click(btn('开始录音'));
    expect(send).toHaveBeenCalledWith({ type: 'start_recording' }, undefined);
    expect(Stream).toHaveBeenCalledWith([track]);
    expect(rec.start).toHaveBeenCalledWith(expect.objectContaining({ tracks: [track] }));
    expect(toast).toHaveBeenLastCalledWith('开始录音。全房都看得到「正在录制」');
    // 台上状态还没刷新出「我在录」：不能当成「服务器结束了」把刚开始的录音停掉
    expect(rec.stop).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('本机开不了麦 → 告诉服务器结束，说没录', async () => {
    const rec = fakeRecorder({ failStart: true });
    const send = vi.fn(async () => ({ ok: true as const, view: view() }));
    const toast = vi.fn();
    await render(<SelfRecording {...base} stage={stageOf(view(), send)} makeRecorder={() => rec} showToast={toast} />);
    await click(btn('录我自己的讲道'));
    await click(btn('开始录音'));
    expect(rec.start).toHaveBeenCalledWith(undefined);
    expect(send).toHaveBeenLastCalledWith({ type: 'stop_recording' }, undefined);
    expect(toast).toHaveBeenLastCalledWith('没能打开麦克风录音，这次没有开始录');
  });

  it('服务器不让录（安全模式 / 有人在录）→ 说服务器的原因，本机不录', async () => {
    const rec = fakeRecorder();
    const send = vi.fn(async () => ({ ok: false as const, code: 'RECORDING_OFF' as const, message: '这个房间开着安全模式，不能录音' }));
    const toast = vi.fn();
    await render(<SelfRecording {...base} stage={stageOf(view(), send as never)} makeRecorder={() => rec} showToast={toast} />);
    await click(btn('录我自己的讲道'));
    await click(btn('开始录音'));
    expect(rec.start).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('这个房间开着安全模式，不能录音');
  });

  it('★ 本人「停止并保存」：停录 → 存文件 → 告诉服务器', async () => {
    const rec = fakeRecorder();
    const save = vi.fn(async () => 'downloaded' as const);
    const send = vi.fn(async () => ({ ok: true as const, view: view() }));
    const toast = vi.fn();
    const props = { ...base, makeRecorder: () => rec, save, showToast: toast };
    await render(<SelfRecording {...props} stage={stageOf(view(), send)} />);
    await click(btn('录我自己的讲道'));
    await click(btn('开始录音'));
    // 服务器回来：我在录
    await render(<SelfRecording {...props} stage={stageOf(view({ recording: { userId: 'me', since: 0 } }), send)} />);
    expect(text()).toContain('你正在录制自己的讲道');
    await click(btn('停止并保存'));
    expect(rec.stop).toHaveBeenCalled();
    const file = (save.mock.calls[0] as unknown as [File])[0];
    expect(file.name).toMatch(/^讲道录音-\d{8}-\d{4}\.webm$/);
    expect(send).toHaveBeenLastCalledWith({ type: 'stop_recording' }, undefined);
    expect(toast).toHaveBeenCalledWith('录音已下载到这台设备');
  });

  it('★ 服务器先结束了（下麦 / 主持请停）→ 本机也停，交给讲员保存；取消了就留着再存', async () => {
    const rec = fakeRecorder();
    const save = vi.fn(async () => 'cancelled' as const);
    const toast = vi.fn();
    const props = { ...base, makeRecorder: () => rec, save, showToast: toast };
    await render(<SelfRecording {...props} stage={stageOf(view())} />);
    await click(btn('录我自己的讲道'));
    await click(btn('开始录音'));
    await render(<SelfRecording {...props} stage={stageOf(view({ recording: { userId: 'me', since: 0 } }))} />);
    await render(<SelfRecording {...props} stage={stageOf(view({ recording: null, seat: null }))} />);
    expect(rec.stop).toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('录音已停止：你已下麦，或主持结束了录音。录到的部分请保存');
    expect(text()).toContain('有一段讲道录音还没保存');
    save.mockResolvedValueOnce('shared' as never);
    await click(btn('保存录音'));
    expect(save).toHaveBeenCalledTimes(2);
    expect(text()).not.toContain('有一段讲道录音还没保存');
  });
});

describe('全房可见', () => {
  it('★ 别人看到「王讲员正在录制自己的讲道」；主持能请停；普通听众不能', async () => {
    const send = vi.fn(async () => ({ ok: true as const, view: view() }));
    await render(<SelfRecording {...base} stage={stageOf(view({ seat: null, recording: { userId: 'spk', since: new Date(2026, 11, 10, 19, 30).getTime() } }), send)} showToast={() => {}} />);
    expect(text()).toContain('王讲员正在录制自己的讲道');
    expect(text()).toContain('只录讲员本人的麦克风 · 19:30 开始');
    expect(btn('请停止录音')).toBeUndefined();
    expect(btn('录我自己的讲道')).toBeUndefined();
    await render(<SelfRecording {...base} stage={stageOf(view({ isManager: true, recording: { userId: 'spk', since: 0 } }), send)} showToast={() => {}} />);
    await click(btn('请停止录音'));
    expect(send).toHaveBeenCalledWith({ type: 'stop_recording' }, undefined);
  });

  it('服务器记着我在录、本机却没在录（页面重开过）→ 如实说，可以结束', async () => {
    const send = vi.fn(async () => ({ ok: true as const, view: view() }));
    await render(<SelfRecording {...base} stage={stageOf(view({ recording: { userId: 'me', since: 0 } }), send)} showToast={() => {}} />);
    await click(btn('录音已中断，结束'));
    expect(send).toHaveBeenCalledWith({ type: 'stop_recording' }, undefined);
  });
});

it('文件名按录音格式给扩展名', () => {
  const at = new Date(2026, 11, 10, 9, 5);
  expect(recordingFileName({ mimeType: 'audio/webm;codecs=opus' }, at)).toBe('讲道录音-20261210-0905.webm');
  expect(recordingFileName({ mimeType: 'audio/mp4' }, at)).toBe('讲道录音-20261210-0905.m4a');
});
