import { fetchAuthed } from './authService';

/**
 * 宣教分享房 · 安全模式与台上化名（V-DEC5）。后端 backend/src/routes/roomAlias.ts，只在服务器内存里。
 *
 *   房主进宣教分享房：声明安全模式（setRoomSafety）；切走时关掉（化名全部作废）。
 *   成员：设 / 取消化名。「化名」标记由服务器拼进显示名，客户端去不掉。
 */

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export const ALIAS_MAX = 12;

export type AliasResult<T> = { ok: true; value: T } | { ok: false; message: string };

const enc = encodeURIComponent;

async function call<T>(path: string, init: RequestInit | undefined, pick: (b: Record<string, unknown>) => T | undefined): Promise<AliasResult<T>> {
  const base = apiBase();
  if (!base) return { ok: false, message: '需要连接服务器才能用化名' };
  let res: Response;
  try {
    res = await fetchAuthed(`${base}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  } catch {
    return { ok: false, message: '网络不太好，没有送到' };
  }
  let body: Record<string, unknown> | null = null;
  try { body = await res.json(); } catch { /* 非 JSON */ }
  if (res.ok && body) {
    const v = pick(body);
    if (v !== undefined) return { ok: true, value: v };
  }
  const msg = body && typeof body.message === 'string' ? body.message : res.status === 429 ? '操作太频繁了，请稍后再试' : '操作没有成功';
  return { ok: false, message: msg };
}

export const setRoomSafety = (roomId: string, on: boolean) =>
  call<boolean>(`/api/rooms/${enc(roomId)}/safety`, { method: 'POST', body: JSON.stringify({ on }) }, b => (b.ok ? on : undefined));

export const fetchMyAlias = (roomId: string) =>
  call<{ safety: boolean; alias: string | null }>(`/api/rooms/${enc(roomId)}/alias`, undefined,
    b => (typeof b.safety === 'boolean' ? { safety: b.safety, alias: typeof b.alias === 'string' ? b.alias : null } : undefined));

/** alias = null：不用化名。 */
export const setMyAlias = (roomId: string, alias: string | null) =>
  call<string | null>(`/api/rooms/${enc(roomId)}/alias`, { method: 'POST', body: JSON.stringify({ alias }) },
    b => (b.ok ? (typeof b.alias === 'string' ? b.alias : null) : undefined));
