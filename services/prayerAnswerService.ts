import { fetchAuthed } from './authService';
import { readScoped, writeScoped } from './scopedLocalStore';

/**
 * 语音房第 2 期 · 代祷「已蒙应允」/「已归档」（后端 backend/src/routes/prayerAnswers.ts）。
 *
 *   setShareAnswered  作者：标已蒙应允（可附一句感恩的话）/ 改回代祷中
 *   setShareArchived  作者或主持：归档 / 取消归档
 *   一起感恩          为它祷告过的人在墙上看到提示；点过「一起感恩」记在这台设备上（按账号分开），不再提示
 *
 * 失败时用服务器的中文原因（如「感恩的话里有不合适的词语」）；数据表还没建 → 「还没开通」。
 */

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export const ANSWER_NOTE_MAX = 140;
export const ANSWER_NOT_READY = '「已蒙应允」还没开通（服务器的数据表还没建好）';

export type AnswerResult = { ok: true } | { ok: false; message: string };

const enc = encodeURIComponent;

async function call(path: string, init: RequestInit): Promise<AnswerResult> {
  const base = apiBase();
  if (!base) return { ok: false, message: '需要连接服务器才能操作' };
  let res: Response;
  try {
    res = await fetchAuthed(`${base}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  } catch {
    return { ok: false, message: '网络不太好，没有送到' };
  }
  let body: { ok?: unknown; error?: unknown; message?: unknown } | null = null;
  try { body = await res.json(); } catch { /* 非 JSON */ }
  if (res.ok && body?.ok) return { ok: true };
  if (res.status === 503 || body?.error === 'NOT_READY') return { ok: false, message: ANSWER_NOT_READY };
  if (res.status === 429) return { ok: false, message: '操作太频繁了，请稍后再试' };
  return { ok: false, message: typeof body?.message === 'string' ? body.message : '操作没有成功' };
}

const sharePath = (roomId: string, shareId: string) => `/api/rooms/${enc(roomId)}/prayer/shares/${enc(shareId)}`;

export const setShareAnswered = (roomId: string, shareId: string, on: boolean, note?: string) =>
  call(`${sharePath(roomId, shareId)}/answered`, on
    ? { method: 'POST', body: JSON.stringify({ note: note?.trim() || null }) }
    : { method: 'DELETE' });

export const setShareArchived = (roomId: string, shareId: string, on: boolean) =>
  call(`${sharePath(roomId, shareId)}/archive`, { method: on ? 'POST' : 'DELETE' });

/* ---------- 一起感恩：这台设备上记得点过哪些 ---------- */

const THANKS_KEY = 'amas_prayer_thanks_seen';
const THANKS_KEEP = 200;

export function thankedShares(): Set<string> {
  try {
    const v = JSON.parse(readScoped(THANKS_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markThanked(shareId: string): void {
  const list = [...thankedShares()].filter(id => id !== shareId);
  list.push(shareId);
  writeScoped(THANKS_KEY, JSON.stringify(list.slice(-THANKS_KEEP)));
}
