import { fetchAuthed } from './authService';

/**
 * 语音房第 2 期 · 举报与房间黑名单（后端 backend/src/routes/roomSafety.ts）。
 * 数据表要 Enos 在库里建好才能用；建之前服务器回 NOT_READY，界面如实说「还没开通」。
 */

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export type ReportKind = 'voice' | 'chat' | 'question' | 'other';
export type ReportReason = 'harassment' | 'spam' | 'unsafe' | 'impersonation' | 'other';

export const REPORT_REASONS: { id: ReportReason; label: string }[] = [
  { id: 'harassment', label: '骚扰、辱骂' },
  { id: 'spam', label: '广告、刷屏' },
  { id: 'unsafe', label: '危险或不当的内容' },
  { id: 'impersonation', label: '冒充别人' },
  { id: 'other', label: '其他' },
];
export const REPORT_DETAIL_MAX = 140;

/** 拉黑期限；days = null 是一直有效，直到主持解除。 */
export const BAN_CHOICES: { label: string; days: number | null }[] = [
  { label: '1 天', days: 1 }, { label: '7 天', days: 7 }, { label: '30 天', days: 30 }, { label: '一直（直到解除）', days: null },
];

export interface RoomReport {
  id: string; targetUserId: string; kind: ReportKind; reason: ReportReason;
  detail: string | null; status: string; createdAt: number;
}
export interface RoomBan { userId: string; until: number | null; createdAt: number }

export type SafetyErrorCode =
  | 'NOT_READY' | 'FORBIDDEN' | 'NOT_FOUND' | 'BAD_REQUEST' | 'RATE_LIMITED' | 'NETWORK' | 'NOT_CONFIGURED' | 'SERVER';

export const SAFETY_ERROR_TEXT: Record<SafetyErrorCode, string> = {
  NOT_READY: '举报和拉黑还没开通（服务器的数据表还没建好）',
  FORBIDDEN: '这一步需要主持来操作',
  NOT_FOUND: '这个人已经不在本房',
  BAD_REQUEST: '操作没有成功',
  RATE_LIMITED: '操作太频繁了，请稍后再试',
  NETWORK: '网络不太好，没有送到',
  NOT_CONFIGURED: '需要连接服务器才能操作',
  SERVER: '服务器暂时出了问题，请稍后再试',
};

export type SafetyResult<T> = { ok: true; value: T } | { ok: false; code: SafetyErrorCode; message: string };

const KNOWN = new Set(Object.keys(SAFETY_ERROR_TEXT));
const enc = encodeURIComponent;

async function call<T>(path: string, init: RequestInit | undefined, pick: (b: Record<string, unknown>) => T | undefined): Promise<SafetyResult<T>> {
  const base = apiBase();
  if (!base) return { ok: false, code: 'NOT_CONFIGURED', message: SAFETY_ERROR_TEXT.NOT_CONFIGURED };
  let res: Response;
  try {
    res = await fetchAuthed(`${base}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  } catch {
    return { ok: false, code: 'NETWORK', message: SAFETY_ERROR_TEXT.NETWORK };
  }
  let body: Record<string, unknown> | null = null;
  try { body = await res.json(); } catch { /* 非 JSON 也要给出原因 */ }
  if (res.ok && body && typeof body === 'object') {
    const v = pick(body);
    if (v !== undefined) return { ok: true, value: v };
  }
  const b = (body ?? {}) as { error?: string; message?: string };
  const code: SafetyErrorCode = b.error && KNOWN.has(b.error)
    ? b.error as SafetyErrorCode
    : res.status === 403 ? 'FORBIDDEN' : res.status === 404 ? 'NOT_FOUND' : res.status === 429 ? 'RATE_LIMITED'
      : res.status === 503 ? 'NOT_READY' : res.status >= 500 ? 'SERVER' : 'BAD_REQUEST';
  // NOT_READY 用我们自己的话说清楚；其余优先用服务器给的中文
  return { ok: false, code, message: code === 'NOT_READY' ? SAFETY_ERROR_TEXT.NOT_READY : b.message || SAFETY_ERROR_TEXT[code] };
}

const root = (roomId: string) => `/api/rooms/${enc(roomId)}`;

/** created = false：你已经举报过这个人。 */
export const reportPerson = (roomId: string, r: { targetUserId: string; kind: ReportKind; reason: ReportReason; detail?: string }) =>
  call<{ created: boolean }>(`${root(roomId)}/reports`, { method: 'POST', body: JSON.stringify(r) },
    b => (b.ok ? { created: Boolean(b.created) } : undefined));

export const fetchReports = (roomId: string) =>
  call<RoomReport[]>(`${root(roomId)}/reports`, undefined, b => (Array.isArray(b.reports) ? b.reports as RoomReport[] : undefined));

export const banPerson = (roomId: string, userId: string, days: number | null) =>
  call<{ until: number | null }>(`${root(roomId)}/bans`, { method: 'POST', body: JSON.stringify({ userId, days }) },
    b => (b.ok ? { until: (b.until as number | null) ?? null } : undefined));

export const unbanPerson = (roomId: string, userId: string) =>
  call<{ stillOutThisSession: boolean }>(`${root(roomId)}/bans/${enc(userId)}`, { method: 'DELETE' },
    b => (b.ok ? { stillOutThisSession: Boolean(b.stillOutThisSession) } : undefined));

export const fetchBans = (roomId: string) =>
  call<RoomBan[]>(`${root(roomId)}/bans`, undefined, b => (Array.isArray(b.bans) ? b.bans as RoomBan[] : undefined));
