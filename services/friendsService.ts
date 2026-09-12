/**
 * friendsService — thin wrapper around the backend's `/api/friends` surface.
 *
 * Mirrors the pattern in `postsService` / `cooperationService`:
 *   - Every method returns `null` / `[]` / `false` on failure so the caller
 *     can stay in fallback (decorative) mode without throwing.
 *   - `isBackendConfigured()` lets callers skip side-effects entirely when
 *     `VITE_API_BASE_URL` is unset (local-only dev / offline mode).
 */

import { fetchAuthed } from './authService';
import { apiOk, apiFail, failureFromResponse, type ApiResult } from './apiResult';

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export function isBackendConfigured(): boolean {
  return apiBase().length > 0;
}

/** Pending request as it appears in the *incoming* list (sender side info). */
export interface IncomingRequest {
  id: string;
  fromUserId: string;
  fromUserName: string;
  fromUserAvatar?: string;
  fromUserRole: string;
  createdAt: number;
}

/** Pending request as it appears in the *outgoing* list (target side info). */
export interface OutgoingRequest {
  id: string;
  toUserId: string;
  toUserName: string;
  toUserAvatar?: string;
  toUserRole: string;
  createdAt: number;
}

/** Friend (public user) record returned by GET /api/friends. */
export interface FriendUser {
  id: string;
  name: string;
  avatar?: string;
  role: string;
}

/**
 * 发好友申请的结果。
 *
 * `alreadyPending` / `alreadyFriends` 对应后端的 **409**
 * （`backend/src/routes/friends.ts:101,104`）—— 那不是失败，
 * 是「你要的状态已经达成了」：申请已经在，或者两个人已经是好友。
 *
 * 这一条特别要紧：申请发出去、服务器写了、响应在路上丢了，用户再点一次
 * 会拿到 409。原来界面把它当失败，于是申请明明在，却被告知两次「请求失败」。
 */
export interface SentFriendRequest {
  /** 新建成功时才有；409 的情况下后端不返回 id。 */
  requestId?: string;
  alreadyPending?: boolean;
  alreadyFriends?: boolean;
}

/** POST /api/friends/requests */
export async function sendFriendRequest(targetUserId: string): Promise<ApiResult<SentFriendRequest>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  try {
    const res = await fetchAuthed(`${base}/api/friends/requests`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetUserId }),
    });
    if (res.status === 409) {
      // 已经达成的状态，不是失败。分清是「已经是好友」还是「申请已在」
      let msg = '';
      try { msg = String(((await res.json()) as { error?: unknown })?.error ?? ''); } catch { /* 无 body 也无妨 */ }
      return apiOk(/friend/i.test(msg) ? { alreadyFriends: true } : { alreadyPending: true });
    }
    if (!res.ok) {
      console.warn('[friendsService.sendFriendRequest] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    /* 2xx 但没有 id：申请**可能已经建了**，只是答复不成形 —— 算结果不明，
       既不当成功（界面会拿 id 去撤回），也不说成没发出去。 */
    try {
      const body = (await res.json()) as { id?: unknown } | null;
      if (!body || typeof body.id !== 'string' || !body.id) return apiFail('server-error', res.status);
      return apiOk({ requestId: body.id });
    } catch {
      return apiFail('server-error', res.status);
    }
  } catch (err) {
    console.warn('[friendsService.sendFriendRequest] network error:', err);
    return apiFail('network');
  }
}

/** DELETE /api/friends/requests/:id — sender cancels their pending request. */
export async function cancelFriendRequest(requestId: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  try {
    const res = await fetchAuthed(`${base}/api/friends/requests/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
    });
    /* 404 等状态说明「那件事已经不需要做了」—— 与用户要的状态一致，
       按已达成处理，不报失败。 */
    if (res.ok || res.status === 404) return apiOk(true as const);
    return failureFromResponse(res);
  } catch (err) {
    console.warn('[friendsService.cancelFriendRequest] network error:', err);
    return apiFail('network');
  }
}

/** POST /api/friends/requests/:id/accept — target accepts. */
export async function acceptFriendRequest(requestId: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  try {
    const res = await fetchAuthed(`${base}/api/friends/requests/${encodeURIComponent(requestId)}/accept`, {
      method: 'POST',
    });
    /* 409 等状态说明「那件事已经不需要做了」—— 与用户要的状态一致，
       按已达成处理，不报失败。 */
    if (res.ok || res.status === 409) return apiOk(true as const);
    return failureFromResponse(res);
  } catch (err) {
    console.warn('[friendsService.acceptFriendRequest] network error:', err);
    return apiFail('network');
  }
}

/** POST /api/friends/requests/:id/reject — target rejects. */
export async function rejectFriendRequest(requestId: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  try {
    const res = await fetchAuthed(`${base}/api/friends/requests/${encodeURIComponent(requestId)}/reject`, {
      method: 'POST',
    });
    /* 404 等状态说明「那件事已经不需要做了」—— 与用户要的状态一致，
       按已达成处理，不报失败。 */
    if (res.ok || res.status === 404 || res.status === 410) return apiOk(true as const);
    return failureFromResponse(res);
  } catch (err) {
    console.warn('[friendsService.rejectFriendRequest] network error:', err);
    return apiFail('network');
  }
}

/** GET /api/friends/requests/incoming — pending requests addressed to the caller. */
export async function listIncoming(): Promise<IncomingRequest[]> {
  const base = apiBase();
  if (!base) return [];
  try {
    const res = await fetchAuthed(`${base}/api/friends/requests/incoming`);
    if (!res.ok) return [];
    const raw = (await res.json()) as unknown;
    return Array.isArray(raw) ? (raw as IncomingRequest[]) : [];
  } catch (err) {
    console.warn('[friendsService.listIncoming] network error:', err);
    return [];
  }
}

/** GET /api/friends/requests/outgoing — pending requests the caller has sent. */
export async function listOutgoing(): Promise<OutgoingRequest[]> {
  const base = apiBase();
  if (!base) return [];
  try {
    const res = await fetchAuthed(`${base}/api/friends/requests/outgoing`);
    if (!res.ok) return [];
    const raw = (await res.json()) as unknown;
    return Array.isArray(raw) ? (raw as OutgoingRequest[]) : [];
  } catch (err) {
    console.warn('[friendsService.listOutgoing] network error:', err);
    return [];
  }
}

/** GET /api/friends — caller's established friendships. */
export async function listFriends(): Promise<FriendUser[]> {
  const base = apiBase();
  if (!base) return [];
  try {
    const res = await fetchAuthed(`${base}/api/friends`);
    if (!res.ok) return [];
    const raw = (await res.json()) as unknown;
    return Array.isArray(raw) ? (raw as FriendUser[]) : [];
  } catch (err) {
    console.warn('[friendsService.listFriends] network error:', err);
    return [];
  }
}

/** DELETE /api/friends/:userId — unfriend. Returns true on success. */
export async function unfriend(userId: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  try {
    const res = await fetchAuthed(`${base}/api/friends/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
    /* 404 等状态说明「那件事已经不需要做了」—— 与用户要的状态一致，
       按已达成处理，不报失败。 */
    if (res.ok || res.status === 404) return apiOk(true as const);
    return failureFromResponse(res);
  } catch (err) {
    console.warn('[friendsService.unfriend] network error:', err);
    return apiFail('network');
  }
}
