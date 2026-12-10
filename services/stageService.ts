// 语音房 2.0 · 台上状态（麦位 / 举手 / 邀请 / 排麦 / 计时）的前端数据层（V-05）。
//
// 设计文档：docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md §6.4、§7.7。
// 服务器是唯一真相源：这里不做任何本地「假装成功」——命令失败就如实带回错误码与文案。
// 身份完全来自登录令牌，请求体里不带自己的 userId。

import { fetchAuthed } from './authService';

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export const isStageBackendConfigured = (): boolean => apiBase().length > 0;

export type MicMode = 'free' | 'request' | 'queue' | 'invite';

export interface StageSeat { index: number; userId: string | null; locked: boolean; muted: boolean }
export interface StageTimer { label: string; startedAt: number; durationSec: number; userId: string | null }

export interface StageSnapshot {
  roomId: string;
  revision: number;
  config: { micMode: MicMode; seatCount: number; speakSeconds: number | null };
  seats: StageSeat[];
  queue: string[];
  invites: { userId: string; seat: number | null; expiresAt: number }[];
  timer: StageTimer | null;
  /** 第 2 期讲员自录：谁在录、从什么时候；没有人在录是 null（老服务器不带这个字段）。 */
  recording?: { userId: string; since: number } | null;
  /** 主持是否允许台上的人录自己的讲道（§8 录音必须主持开启）。 */
  recordingAllowed?: boolean;
  /** 服务器开通了讲员自录没有（默认没有，等 Enos 决定）；没开通时不出现入口与开关。 */
  recordingEnabled?: boolean;
  serverNow: number;
}

export interface StageMe {
  userId: string;
  isManager: boolean;
  seat: number | null;
  muted: boolean;
  queuePosition: number | null;
  invite: { seat: number | null; expiresAt: number } | null;
  canPublish: boolean;
  removed: boolean;
}

export interface StageView { stage: StageSnapshot; me: StageMe }

export type StageCommand =
  | { type: 'raise_hand' } | { type: 'lower_hand' }
  | { type: 'take_seat'; seat: number } | { type: 'leave_seat' }
  | { type: 'invite'; userId: string; seat?: number | null } | { type: 'cancel_invite'; userId: string }
  | { type: 'accept_invite' } | { type: 'decline_invite' }
  | { type: 'approve'; userId: string } | { type: 'deny'; userId: string }
  | { type: 'next_speaker' }
  | { type: 'remove_from_stage'; userId: string }
  | { type: 'set_muted'; muted: boolean; userId?: string }
  | { type: 'mute_all' }
  | { type: 'lock_seat'; seat: number } | { type: 'unlock_seat'; seat: number }
  | { type: 'set_config'; micMode?: MicMode; seatCount?: number; speakSeconds?: number | null }
  | { type: 'start_timer'; label: string; seconds: number; userId?: string | null } | { type: 'stop_timer' }
  | { type: 'remove_from_room'; userId: string }
  | { type: 'start_recording' } | { type: 'stop_recording' } | { type: 'allow_recording'; on: boolean };

export type StageErrorCode =
  | 'FORBIDDEN' | 'REMOVED' | 'CONFLICT' | 'SEAT_TAKEN' | 'SEAT_LOCKED' | 'STAGE_FULL'
  | 'NOT_FOUND' | 'HANDS_CLOSED' | 'RECORDING_BUSY' | 'RECORDING_OFF' | 'BAD_REQUEST' | 'NETWORK' | 'NOT_CONFIGURED' | 'SERVER';

export type StageResult = { ok: true; view: StageView } | { ok: false; code: StageErrorCode; message: string };

/** 统一的温和文案（设计文档附录 A）。服务器带回的 message 优先，它更具体。 */
export const STAGE_ERROR_TEXT: Record<StageErrorCode, string> = {
  FORBIDDEN: '这一步需要主持来操作',
  REMOVED: '你已被主持移出本场聚会',
  CONFLICT: '房间刚有变化，已为你刷新，请再试一次',
  SEAT_TAKEN: '这个麦位刚被别人坐了',
  SEAT_LOCKED: '这个麦位已锁定',
  STAGE_FULL: '麦位已满',
  NOT_FOUND: '邀请已过期',
  HANDS_CLOSED: '现在是仅邀请模式，暂不能举手',
  RECORDING_BUSY: '台上已经有人在录音了',
  RECORDING_OFF: '这个房间开着安全模式，不能录音',
  BAD_REQUEST: '操作没有成功',
  NETWORK: '网络不太好，这一步没有送到',
  NOT_CONFIGURED: '需要连接服务器才能上麦',
  SERVER: '服务器暂时出了问题，请稍后再试',
};

const KNOWN = new Set(Object.keys(STAGE_ERROR_TEXT));
const enc = encodeURIComponent;

async function call(path: string, init?: RequestInit): Promise<StageResult> {
  const base = apiBase();
  if (!base) return { ok: false, code: 'NOT_CONFIGURED', message: STAGE_ERROR_TEXT.NOT_CONFIGURED };
  let res: Response;
  try {
    res = await fetchAuthed(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    return { ok: false, code: 'NETWORK', message: STAGE_ERROR_TEXT.NETWORK };
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* 非 JSON 也要给出原因 */ }
  if (res.ok && body && typeof body === 'object' && 'stage' in body) return { ok: true, view: body as StageView };
  const b = (body ?? {}) as { error?: string; message?: string };
  const code: StageErrorCode = b.error && KNOWN.has(b.error)
    ? b.error as StageErrorCode
    : res.status === 403 ? 'FORBIDDEN' : res.status >= 500 ? 'SERVER' : 'BAD_REQUEST';
  return { ok: false, code, message: b.message || STAGE_ERROR_TEXT[code] };
}

export const fetchStage = (roomId: string) => call(`/api/rooms/${enc(roomId)}/stage`);

export const sendStageCommand = (roomId: string, cmd: StageCommand, expectedRevision?: number) =>
  call(`/api/rooms/${enc(roomId)}/stage/commands`, {
    method: 'POST',
    body: JSON.stringify(expectedRevision === undefined ? cmd : { ...cmd, expectedRevision }),
  });

export const MIC_MODE_LABEL: Record<MicMode, string> = {
  free: '自由麦',
  request: '申请麦',
  queue: '排麦',
  invite: '仅邀请',
};

export const MIC_MODE_HINT: Record<MicMode, string> = {
  free: '空麦位谁都可以直接坐上去',
  request: '举手后由主持同意上麦',
  queue: '举手排队，按顺序轮流发言',
  invite: '不能举手，只有主持邀请',
};
