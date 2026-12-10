import { fetchAuthed } from './authService';
import type { RoomType } from '../components/VoiceRoom/types';

/**
 * 语音房第 2 期 · 预约（后端 backend/src/routes/roomSchedules.ts）。
 * 数据表要 Enos 在库里建好才能用；建之前服务器回 NOT_READY，界面如实说「预约还没开通」。
 *
 *   fetchRoomSchedules   本房还没过去的预约（成员）
 *   createSchedule       排一场（主持 / 同工）
 *   cancelSchedule       取消（主持 / 同工）
 *   fetchUpcoming        大厅「即将开始」：愿意显示、没密码、非宣教分享
 */

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export interface RoomSchedule {
  id: string;
  roomId: string;
  theme: RoomType;
  title: string;
  startsAt: number;
  listed: boolean;
  createdAt: number;
}

export const SCHEDULE_LIMITS = { titleMax: 40, perRoom: 10, maxAheadDays: 60 } as const;
/** 开始前多久起大厅显示「进入」（再早进去房间里还没人）。 */
export const ENTER_EARLY_MS = 15 * 60_000;

export type ScheduleErrorCode =
  | 'NOT_READY' | 'FORBIDDEN' | 'BAD_REQUEST' | 'BAD_TIME' | 'BLOCKED_TEXT' | 'TOO_MANY' | 'RATE_LIMITED' | 'NETWORK' | 'NOT_CONFIGURED' | 'SERVER';

export const SCHEDULE_ERROR_TEXT: Record<ScheduleErrorCode, string> = {
  NOT_READY: '预约还没开通（服务器的数据表还没建好）',
  FORBIDDEN: '排期需要主持来操作',
  BAD_REQUEST: '内容不合法',
  BAD_TIME: '时间要在现在之后、60 天以内',
  BLOCKED_TEXT: '名称里有不合适的词语，请修改',
  TOO_MANY: `一个房间最多先排 ${SCHEDULE_LIMITS.perRoom} 场`,
  RATE_LIMITED: '操作太频繁了，请稍后再试',
  NETWORK: '网络不太好，没有送到',
  NOT_CONFIGURED: '需要连接服务器才能预约',
  SERVER: '服务器暂时出了问题，请稍后再试',
};

export type ScheduleResult<T> = { ok: true; value: T } | { ok: false; code: ScheduleErrorCode; message: string };

const KNOWN = new Set(Object.keys(SCHEDULE_ERROR_TEXT));
const enc = encodeURIComponent;

async function call<T>(path: string, init: RequestInit | undefined, pick: (b: Record<string, unknown>) => T | undefined): Promise<ScheduleResult<T>> {
  const base = apiBase();
  if (!base) return { ok: false, code: 'NOT_CONFIGURED', message: SCHEDULE_ERROR_TEXT.NOT_CONFIGURED };
  let res: Response;
  try {
    res = await fetchAuthed(`${base}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  } catch {
    return { ok: false, code: 'NETWORK', message: SCHEDULE_ERROR_TEXT.NETWORK };
  }
  let body: Record<string, unknown> | null = null;
  try { body = await res.json(); } catch { /* 非 JSON 也要给出原因 */ }
  if (res.ok && body && typeof body === 'object') {
    const v = pick(body);
    if (v !== undefined) return { ok: true, value: v };
  }
  const b = (body ?? {}) as { error?: string; message?: string };
  const code: ScheduleErrorCode = b.error && KNOWN.has(b.error)
    ? b.error as ScheduleErrorCode
    : res.status === 403 ? 'FORBIDDEN' : res.status === 409 ? 'TOO_MANY' : res.status === 429 ? 'RATE_LIMITED'
      : res.status === 503 ? 'NOT_READY' : res.status >= 500 ? 'SERVER' : 'BAD_REQUEST';
  return { ok: false, code, message: code === 'NOT_READY' ? SCHEDULE_ERROR_TEXT.NOT_READY : b.message || SCHEDULE_ERROR_TEXT[code] };
}

const list = (b: Record<string, unknown>) => (Array.isArray(b.schedules) ? b.schedules as RoomSchedule[] : undefined);

export const fetchRoomSchedules = (roomId: string) => call<RoomSchedule[]>(`/api/rooms/${enc(roomId)}/schedules`, undefined, list);

export const createSchedule = (roomId: string, s: { title: string; startsAt: number; theme: RoomType; listed: boolean }) =>
  call<RoomSchedule>(`/api/rooms/${enc(roomId)}/schedules`, { method: 'POST', body: JSON.stringify(s) },
    b => (b.ok && b.schedule && typeof b.schedule === 'object' ? b.schedule as RoomSchedule : undefined));

export const cancelSchedule = (roomId: string, id: string) =>
  call<true>(`/api/rooms/${enc(roomId)}/schedules/${enc(id)}`, { method: 'DELETE' }, b => (b.ok ? true : undefined));

export const fetchUpcoming = (theme?: RoomType) =>
  call<RoomSchedule[]>(`/api/schedules/upcoming${theme ? `?theme=${enc(theme)}` : ''}`, undefined, list);

/* ---------- 时间显示（按这台设备的时区） ---------- */

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** 「今天 19:30」「明天 19:30」「12月12日 周六 19:30」。 */
export function scheduleTimeLabel(startsAt: number, now = Date.now()): string {
  const d = new Date(startsAt);
  const days = Math.round((dayStart(d) - dayStart(new Date(now))) / 86_400_000);
  const head = days === 0 ? '今天' : days === 1 ? '明天' : days === 2 ? '后天'
    : `${d.getMonth() + 1}月${d.getDate()}日 周${WEEK[d.getDay()]}`;
  return `${head} ${hm(d)}`;
}

/** 已经能进了吗（开始前 15 分钟起，到开始后 1 小时内）。 */
export function canEnterNow(startsAt: number, now = Date.now()): boolean {
  return now >= startsAt - ENTER_EARLY_MS && now <= startsAt + 60 * 60_000;
}
