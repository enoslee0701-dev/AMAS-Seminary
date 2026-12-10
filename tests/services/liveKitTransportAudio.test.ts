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
      getTrackPublication(this: { isMicrophoneEnabled: boolean }) { return this.isMicrophoneEnabled ? { track: { sid: 'mic' } } : undefined; },
      unpublishTrack: vi.fn(async function (this: { isMicrophoneEnabled: boolean }) { this.isMicrophoneEnabled = false; }),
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
    AudioPresets: { musicHighQualityStereo: { maxBitrate: 128_000 } },
  };
});

vi.mock('../../services/authService', () => ({
  fetchAuthed: vi.fn(async () => new Response(JSON.stringify({ url: 'wss://lk', token: 't', identity: 'me', expiresAt: 0 }), { status: 200 })),
}));

import { LiveKitTransport } from '../../services/voiceTransport/LiveKitTransport';

interface FakeRoomT {
  fire: (ev: string, ...a: unknown[]) => void;
  startAudio: ReturnType<typeof vi.fn>;
  localParticipant: {
    isMicrophoneEnabled: boolean; failNext: boolean;
    setMicrophoneEnabled: ReturnType<typeof vi.fn>; unpublishTrack: ReturnType<typeof vi.fn>;
  };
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

describe('V-09 音乐模式（敬拜领唱）', () => {
  const MUSIC_CAPTURE = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 };

  it('麦没开时打开音乐模式：只记下，下次开麦用音乐参数（关回声消除 / 降噪 / 自动增益，音乐码率）', async () => {
    const t = new LiveKitTransport({ baseUrl: 'http://api.test' });
    await t.join('r1', 'me', 'me');
    const lp = (lk.rooms[0] as FakeRoomT).localParticipant;
    await t.setMusicMode(true);
    expect(lp.setMicrophoneEnabled).not.toHaveBeenCalled();
    await t.setMicEnabled(true);
    const [on, capture, publish] = lp.setMicrophoneEnabled.mock.calls.at(-1)!;
    expect(on).toBe(true);
    expect(capture).toEqual(MUSIC_CAPTURE);
    expect(publish).toMatchObject({ audioPreset: { maxBitrate: 128_000 }, dtx: false });
    expect(t.isMusicMode()).toBe(true);
  });

  it('★ 麦开着时切换：撤下旧音轨、按新参数重新发布（采集参数只对新音轨生效）', async () => {
    const t = new LiveKitTransport({ baseUrl: 'http://api.test' });
    await t.join('r1', 'me', 'me');
    const lp = (lk.rooms[0] as FakeRoomT).localParticipant;
    await t.setMicEnabled(true);
    expect(lp.setMicrophoneEnabled.mock.calls.at(-1)!.length).toBe(1);   // 普通说话：SDK 默认参数
    await t.setMusicMode(true);
    expect(lp.unpublishTrack).toHaveBeenCalledTimes(1);
    expect(lp.setMicrophoneEnabled.mock.calls.at(-1)![1]).toEqual(MUSIC_CAPTURE);
    expect(t.isMicEnabled()).toBe(true);
    await t.setMusicMode(false);
    expect(lp.unpublishTrack).toHaveBeenCalledTimes(2);
    expect(lp.setMicrophoneEnabled.mock.calls.at(-1)!.length).toBe(1);
  });

  it('关麦不带音乐参数；重复设置同一个值不重新发布', async () => {
    const t = new LiveKitTransport({ baseUrl: 'http://api.test' });
    await t.join('r1', 'me', 'me');
    const lp = (lk.rooms[0] as FakeRoomT).localParticipant;
    await t.setMusicMode(true);
    await t.setMicEnabled(true);
    await t.setMusicMode(true);
    expect(lp.unpublishTrack).not.toHaveBeenCalled();
    await t.setMicEnabled(false);
    expect(lp.setMicrophoneEnabled.mock.calls.at(-1)).toEqual([false]);
  });
});

describe('第 2 期 · 屏蔽的人在本机静音', () => {
  it('★ 屏蔽名单里的人：音轨挂上就静音；改名单立刻生效；不影响别人', async () => {
    const t = new LiveKitTransport({ baseUrl: 'http://api.test' });
    await t.join('r1', 'me', 'me');
    const room = lk.rooms[0] as FakeRoomT;
    t.setSilenced(['bad']);
    room.fire('trackSubscribed', fakeTrack('TR_bad'), {}, { identity: 'bad' });
    room.fire('trackSubscribed', fakeTrack('TR_ok'), {}, { identity: 'ok' });
    const el = (who: string) => document.querySelector<HTMLAudioElement>(`audio[data-amas-peer="${who}"]`)!;
    expect(el('bad').muted).toBe(true);
    expect(el('ok').muted).toBe(false);
    t.setSilenced(['ok']);
    expect(el('bad').muted).toBe(false);
    expect(el('ok').muted).toBe(true);
    t.setSilenced([]);
    expect(el('ok').muted).toBe(false);
    await t.leave();
  });
});
