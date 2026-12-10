// --- LiveKitTransport: real multi-user voice via livekit-client ---
//
// Activated when the factory selects 'livekit' (see ./index.ts). Requires:
//   - VITE_API_BASE_URL pointing at the AMAS backend (which signs the token).
//   - LiveKit cloud project credentials configured in the backend.
//
// The browser NEVER sees the LiveKit API secret. It POSTs to
// `${VITE_API_BASE_URL}/api/voice/token` with { roomName, identity, name }
// and gets back { url, token, expiresAt }.

// `livekit-client` is dynamically imported inside `join()` so the ~500 KB SDK
// is only fetched when the user actually uses LiveKit transport. mock mode
// (the default) does not load it.
import type {
  Room,
  Participant,
  RemoteParticipant,
  LocalParticipant,
  RemoteTrack,
} from 'livekit-client';
import type {
  ParticipantInfo,
  ParticipantRole,
  VoiceTransport,
  VoiceTransportEvents,
} from './types';
import { initialAvatar } from '../imageFallback';
import { fetchAuthed } from '../authService';

interface TokenResponse {
  url: string;
  token: string;
  identity: string;
  expiresAt: number;
}

function backendBase(): string {
  const base = (import.meta as any).env?.VITE_API_BASE_URL as string | undefined;
  return (base ?? '').replace(/\/$/, '');
}

/**
 * 取 LiveKit 短期 token（Phase 4 §3/§4/§5）。
 *
 * - 走 `fetchAuthed`，凭据在 **Authorization 头**，不进 URL / history / Referer
 * - 路径带 roomId，服务端以 requireRoomExists + requireRoomMember 校验成员资格
 * - **不再传 identity / name**：服务器从 JWT 与 users 表派生，客户端无法冒充他人
 * - token 只在内存里用完即弃，不写 localStorage
 */
async function fetchToken(roomId: string, baseOverride?: string): Promise<TokenResponse> {
  const base = baseOverride ?? backendBase();
  if (!base) {
    throw new Error('VITE_API_BASE_URL is not set — cannot fetch LiveKit token.');
  }
  const res = await fetchAuthed(`${base}/api/rooms/${encodeURIComponent(roomId)}/voice/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) {
    // §1 503 = 语音服务未启用，不是系统错误。抛一个可识别的标记，
    // 由 useRoomVoice 转成「语音功能暂未启用」这类平静文案。
    if (res.status === 503) throw new Error('VOICE_SERVICE_UNAVAILABLE');
    if (res.status === 403) throw new Error('VOICE_FORBIDDEN');
    const body = await res.text().catch(() => '');
    throw new Error(`Token fetch failed (${res.status}): ${body}`);
  }
  return (await res.json()) as TokenResponse;
}

function inferRole(p: Participant): ParticipantRole {
  // Custom roles live in participant metadata as JSON ({"role":"host"} etc.),
  // signed by the backend in the LiveKit JWT. Fall back to 'member'.
  const meta = p.metadata;
  if (meta) {
    try {
      const parsed = JSON.parse(meta) as { role?: ParticipantRole };
      if (parsed.role) return parsed.role;
    } catch { /* ignore */ }
  }
  return 'member';
}

// Built lazily after livekit-client loads.
let LK: typeof import('livekit-client') | null = null;

function toParticipantInfo(p: Participant, isSpeakingOverride?: boolean): ParticipantInfo {
  const micTrack = LK ? p.getTrackPublication(LK.Track.Source.Microphone) : undefined;
  const isMuted = micTrack ? Boolean(micTrack.isMuted) : true;
  return {
    id: p.identity,
    name: p.name || p.identity,
    avatar: initialAvatar(p.identity, p.name || p.identity),
    isSpeaking: isSpeakingOverride ?? Boolean(p.isSpeaking),
    isMuted,
    role: inferRole(p),
  };
}

export class LiveKitTransport implements VoiceTransport {
  private micEnabled = false;
  /** V-09 音乐模式（敬拜领唱）：开麦时用音乐的采集与发布参数。 */
  private musicMode = false;
  private connected = false;
  private subscribers = new Set<Partial<VoiceTransportEvents>>();
  private room: Room | null = null;
  private lastSnapshot: ParticipantInfo[] = [];
  private lastSpeaking = new Map<string, boolean>();
  /** 远端音轨挂出来的 <audio> 元素。**不挂就听不到**——livekit-client 不会自己播放远端音频。 */
  private audioEls = new Map<string, HTMLMediaElement[]>();
  /** 我屏蔽的人：他们的 <audio> 在本机静音（第 2 期）。 */
  private silenced = new Set<string>();

  /** @param opts.baseUrl 只给测试用：不经环境变量指定后端地址。 */
  constructor(private readonly opts: { baseUrl?: string } = {}) {}

  async join(roomId: string, userId: string, userName: string): Promise<void> {
    if (this.connected) return;
    void userId; void userName;   // identity 由服务器决定，客户端参数仅保留接口兼容
    const { url, token } = await fetchToken(roomId, this.opts.baseUrl);

    // Lazy-load livekit-client only when the LiveKit transport is actually used.
    if (!LK) LK = await import('livekit-client');
    const { Room, RoomEvent } = LK;

    const room = new Room({ adaptiveStream: true, dynacast: true });
    this.room = room;

    room.on(RoomEvent.ParticipantConnected, () => this.emitSnapshot());
    room.on(RoomEvent.ParticipantDisconnected, () => this.emitSnapshot());
    room.on(RoomEvent.TrackMuted, () => this.emitSnapshot());
    room.on(RoomEvent.TrackUnmuted, () => this.emitSnapshot());
    room.on(RoomEvent.ParticipantMetadataChanged, () => this.emitSnapshot());
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
      const speakingIds = new Set(speakers.map(s => s.identity));
      const all = this.collectAll();
      for (const p of all) {
        const was = this.lastSpeaking.get(p.identity) ?? false;
        const now = speakingIds.has(p.identity);
        if (was !== now) {
          this.lastSpeaking.set(p.identity, now);
          this.emit('onSpeakingChange', p.identity, now);
        }
      }
      this.emitSnapshot();
    });
    room.on(RoomEvent.Disconnected, () => {
      this.connected = false;
      this.detachAll();
      this.emit('onDisconnected');
    });
    // V-05：远端音频必须挂到 <audio> 上才会出声。原来没有这一步——真机上「连上了但一片安静」。
    room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub?: unknown, participant?: { identity?: string }) => {
      if (track.kind !== 'audio') return;
      const el = track.attach();
      el.setAttribute('data-amas-voice', '');
      const who = participant?.identity ?? '';
      el.setAttribute('data-amas-peer', who);
      el.muted = this.silenced.has(who);
      el.style.display = 'none';
      document.body.appendChild(el);
      const key = track.sid ?? '';
      this.audioEls.set(key, [...(this.audioEls.get(key) ?? []), el]);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      if (track.kind !== 'audio') return;
      for (const el of track.detach()) el.remove();
      this.audioEls.delete(track.sid ?? '');
    });
    // 本机麦克风状态的任何变化（自己开关、被主持服务端静音、下麦后权限被收回）都要反映到界面
    room.on(RoomEvent.LocalTrackPublished, () => this.emitSnapshot());
    room.on(RoomEvent.LocalTrackUnpublished, () => this.emitSnapshot());
    room.on(RoomEvent.ParticipantPermissionsChanged, () => this.emitSnapshot());

    await room.connect(url, token);
    this.connected = true;
    // 浏览器 / WebView 的自动播放限制：用户点「加入语音」这一下就是允许播放的手势
    try { await room.startAudio(); } catch { /* 被拦时下一次点击再试，不影响连接 */ }
    if (this.micEnabled) {
      try {
        await room.localParticipant.setMicrophoneEnabled(true, ...this.micOptions());
      } catch (err) {
        console.warn('[LiveKitTransport] setMicrophoneEnabled failed:', err);
      }
    }
    this.emit('onConnected');
    this.emitSnapshot();
  }

  setSilenced(userIds: readonly string[]): void {
    this.silenced = new Set(userIds);
    for (const els of this.audioEls.values()) {
      for (const el of els) el.muted = this.silenced.has(el.getAttribute('data-amas-peer') ?? '');
    }
  }

  getMicTrack(): MediaStreamTrack | null {
    if (!this.room || !this.connected) return null;
    for (const pub of this.room.localParticipant.audioTrackPublications.values()) {
      const t = pub.track?.mediaStreamTrack;
      if (t && t.readyState === 'live') return t;
    }
    return null;
  }

  async leave(): Promise<void> {
    if (!this.room) return;
    try { await this.room.disconnect(); } catch { /* ignore */ }
    this.detachAll();
    this.room = null;
    this.connected = false;
    this.lastSnapshot = [];
    this.lastSpeaking.clear();
  }

  /**
   * 音乐模式的参数（只在开麦时传）：关回声消除 / 降噪 / 自动增益（否则伴奏和长音会被当成噪声压掉），
   * 立体声、音乐高码率，关 DTX（静音检测会把弱音切掉）。普通说话用 SDK 默认值。
   */
  private micOptions(): [] | [Record<string, unknown>, Record<string, unknown>] {
    if (!this.musicMode) return [];
    return [
      { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      { audioPreset: LK?.AudioPresets?.musicHighQualityStereo, dtx: false, red: false, forceStereo: true },
    ];
  }

  async setMusicMode(on: boolean): Promise<void> {
    if (this.musicMode === on) return;
    this.musicMode = on;
    const room = this.room;
    if (!room || !this.connected || !room.localParticipant.isMicrophoneEnabled) return;
    // 麦已经开着：采集参数只在新建音轨时生效，所以撤下旧音轨、按新参数重新发布
    const lp = room.localParticipant;
    const pub = LK ? lp.getTrackPublication(LK.Track.Source.Microphone) : undefined;
    try {
      if (pub?.track) await lp.unpublishTrack(pub.track);
      await lp.setMicrophoneEnabled(true, ...this.micOptions());
    } finally {
      this.emitSnapshot();
    }
  }

  isMusicMode(): boolean { return this.musicMode; }

  async setMicEnabled(enabled: boolean): Promise<void> {
    this.micEnabled = enabled;
    if (!this.room) return;
    try {
      await this.room.localParticipant.setMicrophoneEnabled(enabled, ...(enabled ? this.micOptions() : []));
    } catch (err) {
      // 没有发布权限（不在台上）、权限被拒等：如实抛给调用方，界面以 isMicEnabled 的真实值为准
      this.micEnabled = this.room.localParticipant.isMicrophoneEnabled;
      throw err;
    } finally {
      this.emitSnapshot();
    }
  }

  /**
   * 「麦克风开着」以 SDK 的真实状态为准（useRoomVoice 规则 2）。
   * 原来返回的是上一次想要的值：开麦失败、或被主持在服务端静音后，界面仍显示「已打开」。
   */
  isMicEnabled(): boolean {
    if (this.room && this.connected) return this.room.localParticipant.isMicrophoneEnabled;
    return this.micEnabled;
  }

  private detachAll(): void {
    for (const els of this.audioEls.values()) for (const el of els) el.remove();
    this.audioEls.clear();
  }

  subscribe(events: Partial<VoiceTransportEvents>): () => void {
    this.subscribers.add(events);
    // Replay current snapshot on subscribe so late subscribers get state.
    if (this.lastSnapshot.length) events.onParticipantsChange?.(this.lastSnapshot.slice());
    return () => { this.subscribers.delete(events); };
  }

  getParticipants(): ParticipantInfo[] {
    return this.lastSnapshot.slice();
  }

  // --- internal helpers ---

  private collectAll(): Participant[] {
    if (!this.room) return [];
    const local: LocalParticipant = this.room.localParticipant;
    const remotes: RemoteParticipant[] = Array.from(this.room.remoteParticipants.values());
    return [local, ...remotes];
  }

  private snapshot(): ParticipantInfo[] {
    return this.collectAll().map(p => toParticipantInfo(p, this.lastSpeaking.get(p.identity)));
  }

  private emitSnapshot(): void {
    const snap = this.snapshot();
    this.lastSnapshot = snap;
    this.emit('onParticipantsChange', snap);
  }

  private emit<K extends keyof VoiceTransportEvents>(
    key: K,
    ...args: Parameters<VoiceTransportEvents[K]>
  ): void {
    for (const sub of this.subscribers) {
      const handler = sub[key] as ((...a: any[]) => void) | undefined;
      if (handler) {
        try { handler(...args); } catch (err) { console.warn(`[LiveKitTransport] subscriber ${String(key)} threw:`, err); }
      }
    }
  }
}
