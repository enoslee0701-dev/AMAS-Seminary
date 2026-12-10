// --- VoiceTransport abstraction: shared types ---
//
// This module defines the wire-format-agnostic interface that the voice room
// UI talks to. Whether participants come from a local mock, LiveKit, Agora,
// or any future SFU/MCU, the surface stays the same.
//
// Keep this file free of runtime imports so it can be consumed from anywhere
// (React components, hooks, tests, edge workers) without pulling SDK weight.

/**
 * Role assigned to a participant in a voice room.
 *
 * - `host`      : creator / owner of the room, full moderation rights
 * - `admin`     : delegated moderator
 * - `speaker`   : currently has the floor (mic enabled, on stage)
 * - `listener`  : in the room but cannot speak (audience)
 * - `member`    : generic member, may be promoted to speaker
 */
export type ParticipantRole =
  | 'host'
  | 'admin'
  | 'speaker'
  | 'listener'
  | 'member';

/**
 * Snapshot of a single participant in the room. Transports MUST emit a fresh
 * array (or at least a structurally-different list) whenever any field
 * changes so React consumers can `===`-compare cheaply.
 */
export interface ParticipantInfo {
  id: string;
  name: string;
  avatar: string;
  isSpeaking: boolean;
  isMuted: boolean;
  role: ParticipantRole;
}

/**
 * Event surface that transports fire into. Consumers pass a partial map to
 * `subscribe()`; transports invoke whichever handlers are present.
 *
 * All callbacks are fire-and-forget — transports should not await them.
 */
export interface VoiceTransportEvents {
  /** Full participant list changed (join, leave, role change, mute, etc.). */
  onParticipantsChange: (participants: ParticipantInfo[]) => void;
  /** Granular speaking-state change for one participant. */
  onSpeakingChange: (participantId: string, isSpeaking: boolean) => void;
  /** Non-fatal or fatal transport error. Consumers decide how to surface. */
  onError: (err: Error) => void;
  /** Fired once after `join()` succeeds and the session is live. */
  onConnected: () => void;
  /** Fired after `leave()` or on involuntary disconnect. */
  onDisconnected: () => void;
}

/**
 * The contract every transport implementation must satisfy.
 *
 * Lifecycle: `join` -> (events) -> `leave`. Calling `join` twice without an
 * intervening `leave` is undefined behavior — implementations MAY throw.
 */
export interface VoiceTransport {
  /**
   * Connect to the room. Resolves once the local participant is fully joined
   * and the initial participant snapshot has been delivered via
   * `onParticipantsChange`.
   */
  join(roomId: string, userId: string, userName: string): Promise<void>;

  /**
   * Leave the room and release all resources (audio tracks, timers, sockets).
   * Safe to call multiple times.
   */
  leave(): Promise<void>;

  /** Enable or disable the local microphone. */
  setMicEnabled(enabled: boolean): Promise<void>;

  /** Current local mic state (synchronous, last known). */
  isMicEnabled(): boolean;

  /**
   * 语音房 2.0（V-09）音乐模式：敬拜领唱用。关掉回声消除 / 降噪 / 自动增益，按音乐码率发布，
   * 只影响本机发出的声音。没有实现的 transport（mock / noop）不提供这两个方法。
   */
  setMusicMode?(on: boolean): Promise<void>;
  isMusicMode?(): boolean;

  /**
   * 语音房第 2 期「屏蔽」：在本机把这些人的声音静音（不影响别人，也不通知对方）。
   * 只有能播放远端声音的 transport（LiveKit）提供。
   */
  setSilenced?(userIds: readonly string[]): void;

  /**
   * 第 2 期「讲员自录」：本机正在发布的麦克风音轨（同一条，不另开麦克风——iOS 网页视图第二次开麦会打断第一条）。
   * 闭麦时这条音轨是静音的，录到的也是静音。没连上 / 没有发布 / 不支持 → null。
   */
  getMicTrack?(): MediaStreamTrack | null;

  /**
   * Subscribe to transport events. Returns an unsubscribe function. Multiple
   * subscribers are supported; each receives an independent copy of events.
   */
  subscribe(events: Partial<VoiceTransportEvents>): () => void;

  /** Last known participant snapshot (synchronous, may be empty pre-join). */
  getParticipants(): ParticipantInfo[];
}
