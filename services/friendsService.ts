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
 * ## 409 是「已经有某种关系了」，但**方向不明**
 *
 * 后端那两句 409（`backend/src/routes/friends.ts:101,104`）分别来自
 * `areFriends` 与 `pendingBetween`，而 **`pendingBetween` 查的是任一方向**
 * （`staging/friendStore.ts:101` 的注释与 SQL 都写着 or(a→b, b→a)）。
 *
 * 所以 `Request already pending` **不能证明这条申请是自己发的** —— 很可能是
 * 对方先给你发了申请。上一版据此说「给对方的申请已经在了，等对方确认」，
 * 于是双方互等：真正该做的是**当前用户去处理那条 incoming**。
 *
 * 这一层只如实转述服务端说了什么，**不猜方向**；到底是哪一种由调用方
 * 重新读 incoming / outgoing / friends 去确定。
 */
export type ConflictKind = 'already-friends' | 'request-exists' | 'unknown';

export interface SentFriendRequest {
  /** 新建成功时才有；409 的情况下后端不返回 id。 */
  requestId?: string;
  /** 服务端回了 409：两人之间已经有好友关系或待处理申请。 */
  conflict?: boolean;
  /**
   * 409 的种类。只认后端**原样写出来**的那两句；认不出就是 'unknown' ——
   * 不从 body 里猜（上一版用 /friend/i 去猜，那是没有依据的）。
   * 注意：`request-exists` 也**不含方向**，谁发给谁要另外查。
   */
  conflictKind?: ConflictKind;
}

/** POST /api/friends/requests */
export async function sendFriendRequest(targetUserId: string): Promise<ApiResult<SentFriendRequest>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/friends/requests`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetUserId }),
    });
    if (res.status === 409) {
      /* 不是失败，但也不是「申请已经发出去了」—— 只知道两人之间已经有某种关系。
         种类只认后端原样那两句；别的一律 unknown，交给调用方去查实。 */
      let msg = '';
      try { msg = String(((await res.json()) as { error?: unknown })?.error ?? ''); } catch { /* 无 body 也无妨 */ }
      const kind: ConflictKind =
        msg === 'Already friends.' ? 'already-friends'
        : msg === 'Request already pending.' ? 'request-exists'
        : 'unknown';
      return apiOk({ conflict: true, conflictKind: kind });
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
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** DELETE /api/friends/requests/:id — sender cancels their pending request. */
export async function cancelFriendRequest(requestId: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/friends/requests/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
    });
    /* 404 等状态说明「那件事已经不需要做了」—— 与用户要的状态一致，
       按已达成处理，不报失败。 */
    if (res.ok || res.status === 404) return apiOk(true as const);
    return failureFromResponse(res);
  } catch (err) {
    console.warn('[friendsService.cancelFriendRequest] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** POST /api/friends/requests/:id/accept — target accepts. */
/**
 * POST /api/friends/requests/:id/accept
 *
 * **实查后端**（`backend/src/routes/friends.ts` 的 accept 分支）：只会回
 * 401 / 404 / 403 / 200 / 502 —— **没有 409**。那里有一句注释说「下一次
 * accept 会因为 areFriends 命中而返回 409，可自愈」，与实现对不上，
 * 不能照抄。上一版据此把 409 当成功，是一个没有依据的假设，已去掉。
 *
 * 404 的含义是「这条申请已经不在了」：可能被对方撤回，也可能已经处理过。
 * 那**不等于成为好友**，所以不谎报成功 —— 回 `{ accepted: false, gone: true }`，
 * 由界面把那一条从列表里去掉并如实说明。
 */
export async function acceptFriendRequest(
  requestId: string,
): Promise<ApiResult<{ accepted: boolean; gone?: boolean }>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/friends/requests/${encodeURIComponent(requestId)}/accept`, {
      method: 'POST',
    });
    if (res.ok) return apiOk({ accepted: true });
    if (res.status === 404) return apiOk({ accepted: false, gone: true });
    return failureFromResponse(res);
  } catch (err) {
    console.warn('[friendsService.acceptFriendRequest] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** POST /api/friends/requests/:id/reject — target rejects. */
export async function rejectFriendRequest(requestId: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/friends/requests/${encodeURIComponent(requestId)}/reject`, {
      method: 'POST',
    });
    /* 404 等状态说明「那件事已经不需要做了」—— 与用户要的状态一致，
       按已达成处理，不报失败。 */
    if (res.ok || res.status === 404 || res.status === 410) return apiOk(true as const);
    return failureFromResponse(res);
  } catch (err) {
    console.warn('[friendsService.rejectFriendRequest] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** GET /api/friends/requests/incoming — pending requests addressed to the caller. */
export async function listIncoming(): Promise<ApiResult<IncomingRequest[]>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  /* 原来失败一律返回 []，界面据此说「暂无待处理的好友申请」—— 可能正有人在等你确认（C-013） */
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/friends/requests/incoming`);
    if (!res.ok) return await failureFromResponse(res);
    const raw = (await res.json()) as unknown;
    if (!Array.isArray(raw)) return apiFail('server-error', res.status);
    return apiOk(raw as IncomingRequest[]);
  } catch (err) {
    console.warn('[friendsService.listIncoming] failed:', err);
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** GET /api/friends/requests/outgoing — pending requests the caller has sent. */
export async function listOutgoing(): Promise<ApiResult<OutgoingRequest[]>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/friends/requests/outgoing`);
    if (!res.ok) return await failureFromResponse(res);
    const raw = (await res.json()) as unknown;
    if (!Array.isArray(raw)) return apiFail('server-error', res.status);
    return apiOk(raw as OutgoingRequest[]);
  } catch (err) {
    console.warn('[friendsService.listOutgoing] failed:', err);
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** GET /api/friends — caller's established friendships. */
/**
 * 我的好友清单。
 *
 * 原来失败一律返回 `[]` —— 没配后端、503、连不上、形状不对都变成「一个好友都没有」。
 * 「我的」页那张统计卡据此显示 **0**，那是一句我们没问到就下的断言
 * （同 listCourses / listCourseFiles 两处，改法一致）。
 */
export async function listFriends(): Promise<ApiResult<FriendUser[]>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/friends`);
    if (!res.ok) return await failureFromResponse(res);
    const raw = (await res.json()) as unknown;
    if (!Array.isArray(raw)) return apiFail('server-error');
    return apiOk(raw as FriendUser[]);
  } catch {
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** DELETE /api/friends/:userId — unfriend. Returns true on success. */
export async function unfriend(userId: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/friends/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
    /* 404 等状态说明「那件事已经不需要做了」—— 与用户要的状态一致，
       按已达成处理，不报失败。 */
    if (res.ok || res.status === 404) return apiOk(true as const);
    return failureFromResponse(res);
  } catch (err) {
    console.warn('[friendsService.unfriend] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}
