import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * V-05 · LiveKitTransport 的两处真机问题（修前红）：
 *   1. 远端音频从没挂到 <audio> 上 —— livekit-client 不会自己播放远端音轨，连上了也一片安静；
 *   2. isMicEnabled 返回的是「想要的值」而不是 SDK 真实状态 —— 开麦失败或被主持服务端静音后仍显示已打开。
 */

type Handler = (...a: unknown[]) => void;
const lk = vi.hoisted(() => ({ rooms: [] as unknown[] }));

vi.mock('livekit-client', () => {
  class FakeRoom {
    handlers = new Map<string, Handler[]>();
    remoteParticipants = new Map();
    startAudio = vi.fn(async () => {});
    localParticipant = {
      identity: 'me', name: 'me', metadata: '', isSpeaking: false,
      isMicrophoneEnabled: false,
      failNext: false,
      getTrackPublication: () => undefined,
      setMicrophoneEnabled: vi.fn(async function (this: { isMicrophoneEnabled: boolean; failNext: boolean }, on: boolean) {
        if (this.failNext) { this.failNext = false; throw new Error('insufficient permissions'); }
        this.isMicrophoneEnabled = on;
      }),
    };
    constructor() { lk.rooms.push(this); }
    on(ev: string, fn: Handler) { this.handlers.set(ev, [...(this.handlers.get(ev) ?? []), fn]); return this; }
    fire(ev: string, ...a: unknown[]) { for (const fn of this.handlers.get(ev) ?? []) fn(...a); }
    async connect() {}
    async disconnect() { this.fire('disconnected'); }
  }
  return {
    Room: FakeRoom,
    RoomEvent: {
      ParticipantConnected: 'participantConnected', ParticipantDisconnected: 'participantDisconnected',
      TrackMuted: 'trackMuted', TrackUnmuted: 'trackUnmuted', ParticipantMetadataChanged: 'participantMetadataChanged',
      ActiveSpeakersChanged: 'activeSpeakersChanged', Disconnected: 'disconnected',
      TrackSubscribed: 'trackSubscribed', TrackUnsubscribed: 'trackUnsubscribed',
      LocalTrackPublished: 'localTrackPublished', LocalTrackUnpublished: 'localTrackUnpublished',
      ParticipantPermissionsChanged: 'participantPermissionsChanged',
    },
    Track: { Source: { Microphone: 'microphone' } },
  };
});

vi.mock('../../services/authService', () => ({
  fetchAuthed: vi.fn(async () => new Response(JSON.stringify({ url: 'wss://lk', token: 't', identity: 'me', expiresAt: 0 }), { status: 200 })),
}));

import { LiveKitTransport } from '../../services/voiceTransport/LiveKitTransport';

interface FakeRoomT {
  fire: (ev: string, ...a: unknown[]) => void;
  startAudio: ReturnType<typeof vi.fn>;
  localParticipant: { isMicrophoneEnabled: boolean; failNext: boolean };
}

const fakeTrack = (sid: string, kind = 'audio') => {
  const els: HTMLAudioElement[] = [];
  return {
    sid, kind,
    attach: vi.fn(() => { const el = document.createElement('audio'); els.push(el); return el; }),
    detach: vi.fn(() => els.splice(0)),
  };
};

beforeEach(() => {
  lk.rooms.length = 0;
  document.body.innerHTML = '';
});

describe('LiveKitTransport 远端音频与麦克风真实状态', () => {
  it('★ 订阅到远端音轨就挂到 <audio> 上；取消订阅 / 离开时拿掉', async () => {
    const t = new LiveKitTransport({ baseUrl: 'http://api.test' });
    await t.join('r1', 'me', 'me');
    const room = lk.rooms[0] as FakeRoomT;
    const a = fakeTrack('TR_a');
    room.fire('trackSubscribed', a);
    room.fire('trackSubscribed', fakeTrack('TR_v', 'video'));
    expect(a.attach).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('audio[data-amas-voice]').length).toBe(1);
    room.fire('trackUnsubscribed', a);
    expect(document.querySelectorAll('audio').length).toBe(0);
    room.fire('trackSubscribed', fakeTrack('TR_b'));
    await t.leave();
    expect(document.querySelectorAll('audio').length).toBe(0);
  });

  it('★ 连上后调用 startAudio（点「加入语音」这一下就是允许播放的手势）', async () => {
    const t = new LiveKitTransport({ baseUrl: 'http://api.test' });
    await t.join('r1', 'me', 'me');
    expect((lk.rooms[0] as FakeRoomT).startAudio).toHaveBeenCalled();
  });

  it('★ 开麦失败（不在台上没有发布权限）→ 抛出错误，isMicEnabled 仍是 false', async () => {
    const t = new LiveKitTransport({ baseUrl: 'http://api.test' });
    await t.join('r1', 'me', 'me');
    const room = lk.rooms[0] as FakeRoomT;
    room.localParticipant.failNext = true;
    await expect(t.setMicEnabled(true)).rejects.toThrow();
    expect(t.isMicEnabled()).toBe(false);
  });

  it('★ 被主持在服务端静音（SDK 状态变成关）→ isMicEnabled 读到的是真实值', async () => {
    const t = new LiveKitTransport({ baseUrl: 'http://api.test' });
    await t.join('r1', 'me', 'me');
    await t.setMicEnabled(true);
    expect(t.isMicEnabled()).toBe(true);
    (lk.rooms[0] as FakeRoomT).localParticipant.isMicrophoneEnabled = false;
    expect(t.isMicEnabled()).toBe(false);
  });
});
