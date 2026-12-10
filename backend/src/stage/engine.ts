/**
 * 语音房 2.0 · Stage 引擎（麦位 / 举手 / 邀请 / 排麦 / 闭麦 / 锁麦 / 计时 / 移出）。
 *
 * 设计文档：docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md §6.4、§7.3。
 *
 * ## 纯函数
 * 本文件不碰网络、不碰数据库、不读时钟——`now` 由调用方传入。
 * 每条命令要么返回新状态 + 需要执行的副作用（开 / 关 LiveKit 发布权限、服务端静音），
 * 要么返回错误码且**不改任何状态**。这样每一条规则都能单测钉死。
 *
 * ## 几条不能放松的规则（测试都钉着）
 * 1. 邀请必须本人接受才上麦——主持不能把人直接「抱上麦」开声音。
 * 2. 上麦后默认闭麦，本人点开才有声音。
 * 3. 主持可以闭任何人的麦，**不能开**别人的麦。
 * 4. 0 号是主持位，只有主持（房主或本房同工）能坐。
 * 5. 一个人同时只占一个麦位。
 * 6. 被移出本场的人不能再做任何事。
 * 7. 讲员自录（第 2 期，§5.5 P1；Enos 决定 3）：只有坐在麦位上的人能开始，同时只有一个人；
 *    下麦（任何原因）就自动结束；本人或主持可以结束。全房都看得到「正在录制」。
 *    §8「录音必须主持开启」：主持没打开「允许讲员自录」时，只有主持自己能录；主持关掉 → 正在录的也结束。
 */

export type MicMode = 'free' | 'request' | 'queue' | 'invite';
export const MIC_MODES: readonly MicMode[] = ['free', 'request', 'queue', 'invite'];

export const STAGE_LIMITS = {
  minSeats: 1,
  maxSeats: 8,
  minSpeakSec: 30,
  maxSpeakSec: 3600,
  minTimerSec: 5,
  maxTimerSec: 7200,
  timerLabelMax: 20,
  maxQueue: 100,
  inviteTtlMs: 30_000,
  /** 排麦：发言人计时到点后再给这么久做结束祷告，然后自动换下一位。 */
  autoAdvanceGraceMs: 30_000,
} as const;

export interface Seat {
  /** 0 = 主持位；1..seatCount = 发言麦位。 */
  index: number;
  userId: string | null;
  locked: boolean;
  /** 台上状态里的「闭麦」：本人关麦或被主持闭麦。真实音轨状态以 LiveKit 为准。 */
  muted: boolean;
  since: number | null;
}

export interface StageConfig {
  micMode: MicMode;
  /** 发言麦位数（不含主持位）。 */
  seatCount: number;
  /** 排麦时每人发言秒数；null = 不计时。 */
  speakSeconds: number | null;
}

export interface StageTimer {
  label: string;
  startedAt: number;
  durationSec: number;
  /** 计时对象；null = 全房共同计时（如安静祷告）。 */
  userId: string | null;
}

export interface QueueEntry { userId: string; at: number }
/** 讲员自录：谁在录、从什么时候开始。录音只在讲员自己的设备上，服务器只记这个「正在录」的事实。 */
export interface StageRecording { userId: string; since: number }
export interface Invite { userId: string; seat: number | null; expiresAt: number }

export interface StageState {
  roomId: string;
  revision: number;
  config: StageConfig;
  seats: Seat[];
  queue: QueueEntry[];
  invites: Invite[];
  timer: StageTimer | null;
  /** 讲员自录；null = 没有人在录。 */
  recording: StageRecording | null;
  /** 主持是否允许台上的人录自己的讲道（§8 录音必须主持开启）。默认不允许。 */
  recordingAllowed: boolean;
  /** 本场被移出的人（内存，本场有效）。 */
  removed: string[];
  updatedAt: number;
}

export interface Actor {
  userId: string;
  /** 房主或本房同工（requireRoomManager 同一口径）。 */
  isManager: boolean;
}

export type StageCommand =
  | { type: 'raise_hand' }
  | { type: 'lower_hand' }
  | { type: 'take_seat'; seat: number }
  | { type: 'leave_seat' }
  | { type: 'invite'; userId: string; seat?: number | null }
  | { type: 'cancel_invite'; userId: string }
  | { type: 'accept_invite' }
  | { type: 'decline_invite' }
  | { type: 'approve'; userId: string }
  | { type: 'deny'; userId: string }
  | { type: 'next_speaker' }
  | { type: 'remove_from_stage'; userId: string }
  | { type: 'set_muted'; muted: boolean; userId?: string }
  | { type: 'mute_all' }
  | { type: 'lock_seat'; seat: number }
  | { type: 'unlock_seat'; seat: number }
  | { type: 'set_config'; micMode?: MicMode; seatCount?: number; speakSeconds?: number | null }
  | { type: 'start_timer'; label: string; seconds: number; userId?: string | null }
  | { type: 'stop_timer' }
  | { type: 'remove_from_room'; userId: string }
  | { type: 'start_recording' }
  | { type: 'stop_recording' }
  | { type: 'allow_recording'; on: boolean };

export type StageCommandType = StageCommand['type'];

export const STAGE_COMMAND_TYPES: readonly StageCommandType[] = [
  'raise_hand', 'lower_hand', 'take_seat', 'leave_seat', 'invite', 'cancel_invite',
  'accept_invite', 'decline_invite', 'approve', 'deny', 'next_speaker', 'remove_from_stage',
  'set_muted', 'mute_all', 'lock_seat', 'unlock_seat', 'set_config', 'start_timer', 'stop_timer',
  'remove_from_room', 'start_recording', 'stop_recording', 'allow_recording',
];

export type StageErrorCode =
  | 'FORBIDDEN'       // 这一步需要主持
  | 'REMOVED'         // 本场已被移出
  | 'CONFLICT'        // revision 不符
  | 'SEAT_TAKEN'
  | 'SEAT_LOCKED'
  | 'STAGE_FULL'
  | 'NOT_FOUND'       // 邀请过期 / 不在排队里 / 不在麦上
  | 'HANDS_CLOSED'    // 仅邀请模式不能举手
  | 'RECORDING_BUSY'  // 台上已经有人在录
  | 'BAD_REQUEST';

/** 交给调用方执行的副作用。引擎自己不调 LiveKit。 */
export type StageEffect =
  | { kind: 'grantPublish'; userId: string }
  | { kind: 'revokePublish'; userId: string }
  | { kind: 'muteTrack'; userId: string }
  | { kind: 'disconnect'; userId: string };

export type StageResult =
  | { ok: true; state: StageState; effects: StageEffect[]; changed: boolean }
  | { ok: false; code: StageErrorCode; message: string };

export const DEFAULT_STAGE_CONFIG: StageConfig = { micMode: 'request', seatCount: 8, speakSeconds: null };

export function createStage(roomId: string, now: number, config: Partial<StageConfig> = {}): StageState {
  const cfg = { ...DEFAULT_STAGE_CONFIG, ...config };
  const err = validateConfig(cfg);
  if (err) throw new Error(err);
  return {
    roomId,
    revision: 1,
    config: cfg,
    seats: makeSeats(cfg.seatCount),
    queue: [],
    invites: [],
    timer: null,
    recording: null,
    recordingAllowed: false,
    removed: [],
    updatedAt: now,
  };
}

function makeSeats(seatCount: number): Seat[] {
  return Array.from({ length: seatCount + 1 }, (_, index) => ({
    index, userId: null, locked: false, muted: true, since: null,
  }));
}

function validateConfig(c: StageConfig): string | null {
  if (!MIC_MODES.includes(c.micMode)) return 'micMode 不合法';
  if (!Number.isInteger(c.seatCount) || c.seatCount < STAGE_LIMITS.minSeats || c.seatCount > STAGE_LIMITS.maxSeats) {
    return `麦位数须在 ${STAGE_LIMITS.minSeats}–${STAGE_LIMITS.maxSeats} 之间`;
  }
  if (c.speakSeconds !== null && (!Number.isInteger(c.speakSeconds)
    || c.speakSeconds < STAGE_LIMITS.minSpeakSec || c.speakSeconds > STAGE_LIMITS.maxSpeakSec)) {
    return `每人发言时长须在 ${STAGE_LIMITS.minSpeakSec}–${STAGE_LIMITS.maxSpeakSec} 秒之间`;
  }
  return null;
}

// ───────────────────────────── 查询 ─────────────────────────────

export function seatOf(s: StageState, userId: string): Seat | undefined {
  return s.seats.find(x => x.userId === userId);
}

/** 只有坐在麦位上的人可以发布音频——语音令牌与 LiveKit 权限都以此为准。 */
export function canPublish(s: StageState, userId: string): boolean {
  return Boolean(seatOf(s, userId));
}

export function activeInvite(s: StageState, userId: string, now: number): Invite | undefined {
  return s.invites.find(i => i.userId === userId && i.expiresAt > now);
}

function freeSeat(s: StageState, preferred: number | null | undefined): Seat | undefined {
  if (preferred != null) {
    const p = s.seats[preferred];
    if (p && p.index >= 1 && !p.userId && !p.locked) return p;
  }
  return s.seats.find(x => x.index >= 1 && !x.userId && !x.locked);
}

/** 排麦里「当前发言人」：计时对象优先，否则坐得最早的非主持位发言人。 */
export function currentSpeaker(s: StageState): Seat | undefined {
  if (s.timer?.userId) {
    const t = seatOf(s, s.timer.userId);
    if (t) return t;
  }
  return s.seats
    .filter(x => x.index >= 1 && x.userId)
    .sort((a, b) => (a.since ?? 0) - (b.since ?? 0))[0];
}

// ───────────────────────────── 命令 ─────────────────────────────

const fail = (code: StageErrorCode, message: string): StageResult => ({ ok: false, code, message });

/** 状态的深拷贝——命令在拷贝上改，失败时原状态一个字节不变。 */
function clone(s: StageState): StageState {
  return {
    ...s,
    config: { ...s.config },
    seats: s.seats.map(x => ({ ...x })),
    queue: s.queue.map(x => ({ ...x })),
    invites: s.invites.map(x => ({ ...x })),
    timer: s.timer ? { ...s.timer } : null,
    recording: s.recording ? { ...s.recording } : null,
    removed: [...s.removed],
  };
}

function vacate(seat: Seat, effects: StageEffect[]): void {
  if (!seat.userId) return;
  effects.push({ kind: 'revokePublish', userId: seat.userId });
  seat.userId = null;
  seat.muted = true;
  seat.since = null;
}

function sit(s: StageState, seat: Seat, userId: string, now: number, effects: StageEffect[]): void {
  const old = seatOf(s, userId);
  if (old) {                       // 换位：不重新授权，也不收回
    old.userId = null; old.muted = true; old.since = null;
  } else {
    effects.push({ kind: 'grantPublish', userId });
  }
  seat.userId = userId;
  seat.muted = true;               // 规则 2：上麦默认闭麦
  seat.since = now;
  s.queue = s.queue.filter(q => q.userId !== userId);
  s.invites = s.invites.filter(i => i.userId !== userId);
  // 排麦 + 设了时长：上麦即开始给这个人计时
  if (s.config.micMode === 'queue' && s.config.speakSeconds && seat.index >= 1) {
    s.timer = { label: '发言', startedAt: now, durationSec: s.config.speakSeconds, userId };
  }
}

function clearTimerFor(s: StageState, userId: string): void {
  if (s.timer?.userId === userId) s.timer = null;
}

function inviteUser(s: StageState, userId: string, seat: number | null, now: number): StageErrorCode | null {
  if (seatOf(s, userId)) return 'BAD_REQUEST';
  if (seat != null) {
    const p = s.seats[seat];
    if (!p || p.index < 1) return 'BAD_REQUEST';
    if (p.locked) return 'SEAT_LOCKED';
    if (p.userId) return 'SEAT_TAKEN';
  } else if (!freeSeat(s, null)) {
    return 'STAGE_FULL';
  }
  s.invites = s.invites.filter(i => i.userId !== userId);
  s.invites.push({ userId, seat, expiresAt: now + STAGE_LIMITS.inviteTtlMs });
  s.queue = s.queue.filter(q => q.userId !== userId);
  return null;
}

/** 请当前发言人下麦，并邀请排在最前面的人（排麦的「下一位」）。 */
function advance(s: StageState, now: number, effects: StageEffect[]): void {
  const cur = currentSpeaker(s);
  const vacated = cur?.index ?? null;
  if (cur?.userId) {
    clearTimerFor(s, cur.userId);
    vacate(cur, effects);
  }
  const head = s.queue[0];
  if (head) inviteUser(s, head.userId, vacated != null && !s.seats[vacated]!.locked ? vacated : null, now);
}

const ERR_TEXT: Record<StageErrorCode, string> = {
  FORBIDDEN: '这一步需要主持来操作',
  REMOVED: '你已被主持移出本场聚会',
  CONFLICT: '房间刚有变化，请刷新后再试',
  SEAT_TAKEN: '这个麦位刚被别人坐了',
  SEAT_LOCKED: '这个麦位已锁定',
  STAGE_FULL: '麦位已满',
  NOT_FOUND: '没有找到对应的邀请或排队',
  HANDS_CLOSED: '现在是仅邀请模式，暂不能举手',
  RECORDING_BUSY: '台上已经有人在录音了',
  BAD_REQUEST: '请求不合法',
};

const err = (code: StageErrorCode, detail?: string) => fail(code, detail ?? ERR_TEXT[code]);

export function applyCommand(
  state: StageState, actor: Actor, cmd: StageCommand, now: number,
  opts: { expectedRevision?: number } = {},
): StageResult {
  if (opts.expectedRevision !== undefined && opts.expectedRevision !== state.revision) return err('CONFLICT');
  if (state.removed.includes(actor.userId)) return err('REMOVED');
  const s = clone(state);
  // 过期邀请顺手清掉，免得「接受」到一个已经过期的邀请
  s.invites = s.invites.filter(i => i.expiresAt > now);
  const effects: StageEffect[] = [];
  const me = actor.userId;
  const manager = actor.isManager;

  switch (cmd.type) {
    case 'raise_hand': {
      if (seatOf(s, me)) return err('BAD_REQUEST', '你已经在麦上');
      if (s.config.micMode === 'invite' && !manager) return err('HANDS_CLOSED');
      if (s.queue.some(q => q.userId === me)) return done(state, s, effects, now, false);
      if (s.queue.length >= STAGE_LIMITS.maxQueue) return err('STAGE_FULL', '排队人数已满');
      s.queue.push({ userId: me, at: now });
      break;
    }
    case 'lower_hand': {
      if (!s.queue.some(q => q.userId === me)) return done(state, s, effects, now, false);
      s.queue = s.queue.filter(q => q.userId !== me);
      break;
    }
    case 'take_seat': {
      const seat = s.seats[cmd.seat];
      if (!seat || !Number.isInteger(cmd.seat)) return err('BAD_REQUEST', '没有这个麦位');
      if (seat.index === 0 && !manager) return err('FORBIDDEN', '主持位只有主持能坐');
      if (seat.index >= 1 && s.config.micMode !== 'free' && !manager) return err('FORBIDDEN', '现在需要举手，等主持邀请上麦');
      if (seat.userId === me) return done(state, s, effects, now, false);
      if (seat.locked) return err('SEAT_LOCKED');
      if (seat.userId) return err('SEAT_TAKEN');
      sit(s, seat, me, now, effects);
      break;
    }
    case 'leave_seat': {
      const seat = seatOf(s, me);
      if (!seat) return done(state, s, effects, now, false);
      clearTimerFor(s, me);
      vacate(seat, effects);
      break;
    }
    case 'invite': {
      if (!manager) return err('FORBIDDEN');
      if (!cmd.userId) return err('BAD_REQUEST');
      if (s.removed.includes(cmd.userId)) return err('REMOVED', '此人已被移出本场');
      const e = inviteUser(s, cmd.userId, cmd.seat ?? null, now);
      if (e) return err(e, e === 'BAD_REQUEST' ? '此人已经在麦上，或麦位不对' : undefined);
      break;
    }
    case 'cancel_invite': {
      if (!manager) return err('FORBIDDEN');
      if (!s.invites.some(i => i.userId === cmd.userId)) return done(state, s, effects, now, false);
      s.invites = s.invites.filter(i => i.userId !== cmd.userId);
      break;
    }
    case 'accept_invite': {
      const inv = activeInvite(s, me, now);
      if (!inv) return err('NOT_FOUND', '邀请已过期');
      const seat = freeSeat(s, inv.seat);
      if (!seat) return err('STAGE_FULL');
      sit(s, seat, me, now, effects);
      break;
    }
    case 'decline_invite': {
      if (!s.invites.some(i => i.userId === me)) return done(state, s, effects, now, false);
      s.invites = s.invites.filter(i => i.userId !== me);
      break;
    }
    case 'approve': {
      if (!manager) return err('FORBIDDEN');
      if (!s.queue.some(q => q.userId === cmd.userId)) return err('NOT_FOUND', '此人不在排队里');
      const e = inviteUser(s, cmd.userId, null, now);
      if (e) return err(e);
      break;
    }
    case 'deny': {
      if (!manager) return err('FORBIDDEN');
      if (!s.queue.some(q => q.userId === cmd.userId)) return done(state, s, effects, now, false);
      s.queue = s.queue.filter(q => q.userId !== cmd.userId);
      break;
    }
    case 'next_speaker': {
      if (!manager) return err('FORBIDDEN');
      if (!currentSpeaker(s) && s.queue.length === 0) return done(state, s, effects, now, false);
      advance(s, now, effects);
      break;
    }
    case 'remove_from_stage': {
      if (!manager) return err('FORBIDDEN');
      const seat = seatOf(s, cmd.userId);
      if (!seat) return done(state, s, effects, now, false);
      clearTimerFor(s, cmd.userId);
      vacate(seat, effects);
      break;
    }
    case 'set_muted': {
      const target = cmd.userId ?? me;
      const seat = seatOf(s, target);
      if (target !== me) {
        if (!manager) return err('FORBIDDEN');
        // 规则 3：主持只能闭别人的麦，不能替别人开麦
        if (!cmd.muted) return err('FORBIDDEN', '主持不能替别人开麦，请对方自己打开');
      }
      if (!seat) return err('NOT_FOUND', '不在麦上');
      if (seat.muted === cmd.muted) return done(state, s, effects, now, false);
      seat.muted = cmd.muted;
      if (cmd.muted && target !== me) effects.push({ kind: 'muteTrack', userId: target });
      break;
    }
    case 'mute_all': {
      if (!manager) return err('FORBIDDEN');
      let any = false;
      for (const seat of s.seats) {
        if (seat.userId && seat.userId !== me && !seat.muted) {
          seat.muted = true;
          effects.push({ kind: 'muteTrack', userId: seat.userId });
          any = true;
        }
      }
      if (!any) return done(state, s, effects, now, false);
      break;
    }
    case 'lock_seat':
    case 'unlock_seat': {
      if (!manager) return err('FORBIDDEN');
      const seat = s.seats[cmd.seat];
      if (!seat || seat.index < 1) return err('BAD_REQUEST', '主持位不能锁');
      const lock = cmd.type === 'lock_seat';
      if (seat.locked === lock) return done(state, s, effects, now, false);
      if (lock && seat.userId) { clearTimerFor(s, seat.userId); vacate(seat, effects); }
      seat.locked = lock;
      break;
    }
    case 'set_config': {
      if (!manager) return err('FORBIDDEN');
      const next: StageConfig = {
        micMode: cmd.micMode ?? s.config.micMode,
        seatCount: cmd.seatCount ?? s.config.seatCount,
        speakSeconds: cmd.speakSeconds === undefined ? s.config.speakSeconds : cmd.speakSeconds,
      };
      const bad = validateConfig(next);
      if (bad) return err('BAD_REQUEST', bad);
      if (next.seatCount < s.config.seatCount) {
        for (const seat of s.seats.slice(next.seatCount + 1)) {
          if (seat.userId) { clearTimerFor(s, seat.userId); vacate(seat, effects); }
        }
        s.seats = s.seats.slice(0, next.seatCount + 1);
        s.invites = s.invites.map(i => (i.seat != null && i.seat > next.seatCount ? { ...i, seat: null } : i));
      } else if (next.seatCount > s.config.seatCount) {
        for (let i = s.config.seatCount + 1; i <= next.seatCount; i++) {
          s.seats.push({ index: i, userId: null, locked: false, muted: true, since: null });
        }
      }
      // 切到「仅邀请」= 收起所有举手
      if (next.micMode === 'invite') s.queue = [];
      s.config = next;
      break;
    }
    case 'start_timer': {
      if (!manager) return err('FORBIDDEN');
      const label = String(cmd.label ?? '').trim().slice(0, STAGE_LIMITS.timerLabelMax);
      if (!label || !Number.isInteger(cmd.seconds)
        || cmd.seconds < STAGE_LIMITS.minTimerSec || cmd.seconds > STAGE_LIMITS.maxTimerSec) {
        return err('BAD_REQUEST', '计时须有名称，时长 5 秒到 2 小时');
      }
      s.timer = { label, startedAt: now, durationSec: cmd.seconds, userId: cmd.userId ?? null };
      break;
    }
    case 'stop_timer': {
      if (!manager) return err('FORBIDDEN');
      if (!s.timer) return done(state, s, effects, now, false);
      s.timer = null;
      break;
    }
    case 'remove_from_room': {
      if (!manager) return err('FORBIDDEN');
      if (cmd.userId === me) return err('BAD_REQUEST', '不能移出自己');
      if (s.removed.includes(cmd.userId)) return done(state, s, effects, now, false);
      const seat = seatOf(s, cmd.userId);
      if (seat) { clearTimerFor(s, cmd.userId); vacate(seat, effects); }
      s.queue = s.queue.filter(q => q.userId !== cmd.userId);
      s.invites = s.invites.filter(i => i.userId !== cmd.userId);
      s.removed.push(cmd.userId);
      effects.push({ kind: 'disconnect', userId: cmd.userId });
      break;
    }
    case 'start_recording': {
      if (!seatOf(s, me)) return err('FORBIDDEN', '上麦以后才能录自己的讲道');
      if (!manager && !s.recordingAllowed) return err('FORBIDDEN', '主持还没有允许讲员录音');
      if (s.recording?.userId === me) return done(state, s, effects, now, false);
      if (s.recording) return err('RECORDING_BUSY');
      s.recording = { userId: me, since: now };
      break;
    }
    case 'stop_recording': {
      if (!s.recording) return done(state, s, effects, now, false);
      if (s.recording.userId !== me && !manager) return err('FORBIDDEN');
      s.recording = null;
      break;
    }
    case 'allow_recording': {
      if (!manager) return err('FORBIDDEN');
      const on = cmd.on === true;
      if (Boolean(s.recordingAllowed) === on) return done(state, s, effects, now, false);
      s.recordingAllowed = on;
      // 关掉：正在录的台上的人也结束（主持自己在录的不受影响——主持录自己不靠这个开关）
      if (!on && s.recording && s.recording.userId !== me) s.recording = null;
      break;
    }
    default:
      return err('BAD_REQUEST', '未知命令');
  }
  return done(state, s, effects, now, true);
}

function done(prev: StageState, s: StageState, effects: StageEffect[], now: number, changed: boolean): StageResult {
  if (!changed) return { ok: true, state: prev, effects: [], changed: false };
  // 规则 7：录音的人不在麦位上了（下麦、被请下、换下一位、离线、被移出、麦位变少）→ 录音结束
  if (s.recording && !seatOf(s, s.recording.userId)) s.recording = null;
  s.revision = prev.revision + 1;
  s.updatedAt = now;
  return { ok: true, state: s, effects, changed: true };
}

// ───────────────────────────── 定时清理 ─────────────────────────────

/**
 * 周期调用：
 *   · 过期邀请清掉；
 *   · `online` 给出时，不在线的人自动下麦、移出排队（离线 = 在线心跳已超时，宽限由 presence 自己的 TTL 决定）；
 *   · 排麦：发言人计时到点再过 autoAdvanceGraceMs，自动换下一位；
 *     发言位上没人、也没有待接受的邀请时，邀请队首（接力不断档，V-08）。
 * 没有变化时返回原状态、changed=false。
 */
export function sweep(state: StageState, now: number, online: ReadonlySet<string> | null): StageResult {
  const s = clone(state);
  const effects: StageEffect[] = [];
  let changed = false;

  const before = s.invites.length;
  s.invites = s.invites.filter(i => i.expiresAt > now);
  if (s.invites.length !== before) changed = true;

  if (online) {
    for (const seat of s.seats) {
      if (seat.userId && !online.has(seat.userId)) {
        clearTimerFor(s, seat.userId);
        vacate(seat, effects);
        changed = true;
      }
    }
    const q = s.queue.length;
    s.queue = s.queue.filter(x => online.has(x.userId));
    const inv = s.invites.length;
    s.invites = s.invites.filter(x => online.has(x.userId));
    if (s.queue.length !== q || s.invites.length !== inv) changed = true;
  }

  const t = s.timer;
  if (s.config.micMode === 'queue' && t?.userId
    && now >= t.startedAt + t.durationSec * 1000 + STAGE_LIMITS.autoAdvanceGraceMs) {
    if (seatOf(s, t.userId)) advance(s, now, effects);
    else s.timer = null;
    changed = true;
  }

  // V-08 接力不断档：排麦时发言位上没人、也没有待接受的邀请，就邀请排在最前面的人。
  // 覆盖「发言人自己下麦」「被轮到的人 30 秒没接受 / 婉拒」两种情况；仍须本人接受才上麦（规则 1）。
  if (s.config.micMode === 'queue' && s.queue.length > 0 && s.invites.length === 0
    && !s.seats.some(x => x.index >= 1 && x.userId) && freeSeat(s, null)) {
    if (inviteUser(s, s.queue[0]!.userId, null, now) === null) changed = true;
  }

  return done(state, s, effects, now, changed);
}

/** 房间里还有没有「正在进行」的东西——没有就可以从内存里回收。 */
export function isIdle(s: StageState): boolean {
  return s.seats.every(x => !x.userId) && s.queue.length === 0 && s.invites.length === 0 && !s.timer && !s.recording;
}
