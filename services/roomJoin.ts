import { fetchAuthed } from './authService';

/**
 * 进房（POST /api/rooms/:roomId/join）的唯一实现，语音房外壳（roomPresenceService）和祷告室（prayerRoomService）共用。
 *
 * 服务器拒绝进房有两种是要当面说清楚的（第 2 期）：
 *   BANNED_FROM_ROOM      被主持拉黑，期限内不能进（until 为空 = 直到主持解除）
 *   REMOVED_FROM_SESSION  本场被主持移出，这一场结束前不能再进
 * 原来这两种和网络失败一样回 null，人进了房间却什么都用不了，也不知道为什么。
 * 其余失败仍回 null（调用方原有的处理不变）。
 */

export type JoinRefusal = { kind: 'banned'; until: number | null } | { kind: 'removed' };

export interface JoinReply {
  ok: boolean;
  roomId?: string;
  memberCount?: number;
  voiceCapability?: { available: boolean };
  refusal?: JoinRefusal;
}

export function joinRefusalOf(body: unknown): JoinRefusal | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { error?: unknown; until?: unknown };
  if (b.error === 'BANNED_FROM_ROOM') return { kind: 'banned', until: typeof b.until === 'number' ? b.until : null };
  if (b.error === 'REMOVED_FROM_SESSION') return { kind: 'removed' };
  return null;
}

export function joinRefusalText(r: JoinRefusal): string {
  if (r.kind === 'removed') return '你已被主持移出本场聚会，这一场结束前不能再进入。';
  if (r.until === null) return '你已被这个房间的主持拉黑，暂时不能进入。';
  const d = new Date(r.until);
  return `你已被这个房间的主持拉黑，${d.getMonth() + 1} 月 ${d.getDate()} 日之前不能进入。`;
}

export async function postJoin(base: string, roomId: string, password?: string): Promise<JoinReply | null> {
  let res: Response;
  try {
    res = await fetchAuthed(`${base}/api/rooms/${encodeURIComponent(roomId)}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(password ? { password } : {}),
    });
  } catch {
    return null;
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* 非 JSON */ }
  if (res.ok) return body && typeof body === 'object' ? body as JoinReply : null;
  if (res.status === 403) {
    const refusal = joinRefusalOf(body);
    if (refusal) return { ok: false, refusal };
  }
  return null;
}
