/**
 * postsService — thin wrapper around the backend's `/api/posts` surface.
 *
 * All methods degrade to `null` (or an empty array) when the backend is
 * not configured or the request fails, so the caller can fall back to its
 * existing localStorage / mock data flow without throwing.
 *
 * Auth-required calls go through `authService.fetchAuthed` so the bearer
 * token is attached and refreshed transparently.
 *
 * Shape mapping
 * -------------
 * The backend's serialized post (see `backend/src/routes/posts.ts ::
 * serializePost`) uses `timestamp: number` and exposes `likes` +
 * `likedByMe` directly, but no `likedByUsers` list and no human-readable
 * `comments` count. The frontend's `CommunityPost` type (defined in
 * `components/CommunityView.tsx`) uses `timestamp: string`, `comments:
 * number`, `likedByUsers: Liker[]`, and `connectionStatus: 'none' |
 * 'sent' | 'connected'`. We bridge the gap here so the component can be
 * wired up without changing its existing rendering code.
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

export interface PostComment {
  id: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  content: string;
  timestamp: number;
}

/** Server wire shape — what /api/posts returns. */
export interface ServerPost {
  id: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  userRole: string;
  content: string;
  images: string[];
  timestamp: number;
  likes: number;
  likedByMe: boolean;
  commentList: PostComment[];
  category: string;
  sharedRoom?: unknown;
  linkedCourseId?: string;
}

/** Back-compat alias — earlier exports referenced `Post`. */
export type Post = ServerPost;

/**
 * Frontend-shaped post — matches `CommunityPost` in CommunityView.tsx
 * (kept structural rather than imported to avoid a circular dep with the
 * component file). Only the fields the wire layer can populate are
 * included; everything else (e.g. `connectionStatus`) is defaulted.
 */
export interface MappedPost {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  userRole: string;
  content: string;
  images?: string[];
  timestamp: string;
  likes: number;
  comments: number;
  likedByMe: boolean;
  likedByUsers: { id: string; name: string; avatar: string }[];
  commentList?: {
    id: string;
    userId: string;
    userName: string;
    content: string;
    userAvatar?: string;
    userRole?: string;
  }[];
  category: string;
  connectionStatus: 'none' | 'sent' | 'connected';
  sharedRoom?: unknown;
  linkedCourseId?: string;
}

/**
 * Format a numeric server timestamp into the short Chinese relative
 * label the existing UI expects ("刚刚", "5分钟前", "2小时前", or a
 * "YYYY-M-D" date for older items). Matches the rough granularity of
 * the mock data so the rendered feed feels consistent.
 */
function relativeLabel(tsMs: number): string {
  const diff = Date.now() - tsMs;
  if (!Number.isFinite(diff) || diff < 0) return '刚刚';
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return '刚刚';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}小时前`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}天前`;
  const d = new Date(tsMs);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Convert a backend `ServerPost` to the frontend `CommunityPost` shape. */
export function toMappedPost(p: ServerPost): MappedPost {
  return {
    id: p.id,
    userId: p.userId,
    userName: p.userName,
    userAvatar: p.userAvatar ?? '',
    userRole: p.userRole,
    content: p.content,
    images: Array.isArray(p.images) ? p.images : [],
    timestamp: relativeLabel(p.timestamp),
    likes: typeof p.likes === 'number' ? p.likes : 0,
    comments: Array.isArray(p.commentList) ? p.commentList.length : 0,
    likedByMe: !!p.likedByMe,
    // Server doesn't track full liker list; leave empty so the UI renders
    // the heart count via `likes` and skips the avatar stack.
    likedByUsers: [],
    commentList: Array.isArray(p.commentList)
      ? p.commentList.map(c => ({
          id: c.id,
          userId: c.userId,
          userName: c.userName,
          userAvatar: c.userAvatar,
          content: c.content,
        }))
      : [],
    category: p.category,
    connectionStatus: 'none',
    sharedRoom: p.sharedRoom,
    linkedCourseId: p.linkedCourseId,
  };
}

export interface CreatePostInput {
  content: string;
  category: string;
  images?: string[];
  sharedRoom?: unknown;
  linkedCourseId?: string;
}

/**
 * GET /api/posts。
 *
 * **带原因回去**（C-016）：原来失败一律返回 `[]`，界面据此保留内置示例并说
 * 「学院后端接通后会换成真实动态」—— 可后端明明接通了，只是这次没取到。
 * 空数组现在只表示「服务端答复了：一条都没有」。
 */
export async function listPosts(
  opts: { since?: number; limit?: number } = {},
): Promise<ApiResult<MappedPost[]>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  const url = new URL(`${base}/api/posts`);
  if (opts.since !== undefined) url.searchParams.set('since', String(opts.since));
  if (opts.limit !== undefined) url.searchParams.set('limit', String(opts.limit));
  let res: Response | undefined;
  try {
    // fetchAuthed will still work even when no token is stored — it just
    // omits the bearer header. That's what we want here since GET is public
    // but we'd like `likedByMe` populated when the user is logged in.
    res = await fetchAuthed(url.toString());
    if (!res.ok) {
      console.warn('[postsService.listPosts] backend rejected:', res.status);
      return await failureFromResponse(res);
    }
    const raw = (await res.json()) as ServerPost[];
    if (!Array.isArray(raw)) return apiFail('server-error', res.status);
    return apiOk(raw.map(toMappedPost));
  } catch (err) {
    console.warn('[postsService.listPosts] failed:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** POST /api/posts — returns the created post, or null on failure. */
/**
 * 四个写入口都**带原因**回去。
 *
 * 原来一律 `return null`，于是界面只能猜：发帖失败说「未连接服务器」——
 * 而 503 是服务器答了、401/403 更不是没连上；点赞失败干脆一个字不说，
 * 心自己跳回去，用户只会以为自己点错了。
 *
 * 规矩沿用 services/apiResult.ts（只有 network 说连不上、只有 401/403 提权限、
 * 不可重试的不说「稍后重试」），不在这里另立一套。
 */
export async function createPost(input: CreatePostInput): Promise<ApiResult<MappedPost>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/posts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      console.warn('[postsService.createPost] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    /* 2xx 了才读 body。读不出来要跟「请求没送到」分开记：这时候服务端
       **很可能已经写了**，归成 network 会让界面说出「只留在这台设备上」
       这种没有依据的话。归 server-error —— 上层把它算作「结果不明」。 */
    try {
      const raw = (await res.json()) as ServerPost | null;
      /* 200 但 body 是 null / 没有 id：帖子**可能已经建了**，但这次答复不成形。
         不能当成功（界面会拿它替换乐观条目），也不能说成没建。 */
      if (!raw || typeof raw !== 'object' || !raw.id) return apiFail('server-error', res.status);
      return apiOk(toMappedPost(raw));
    } catch (err) {
      console.warn('[postsService.createPost] response unreadable:', err);
      return apiFail('server-error', res.status);
    }
  } catch (err) {
    console.warn('[postsService.createPost] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** DELETE /api/posts/:id */
export async function deletePost(id: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return failureFromResponse(res);
    return apiOk(true as const);
  } catch (err) {
    console.warn('[postsService.deletePost] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** POST /api/posts/:id/like */
export async function likePost(id: string): Promise<ApiResult<{ likes: number; likedByMe: boolean }>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/posts/${encodeURIComponent(id)}/like`, {
      method: 'POST',
    });
    if (!res.ok) return failureFromResponse(res);
    try {
      const body = (await res.json()) as { likes?: unknown; likedByMe?: unknown } | null;
      // 拿不到可用的计数就不算成功 —— 界面会直接用这两个字段渲染
      if (!body || typeof body.likes !== 'number' || typeof body.likedByMe !== 'boolean') {
        return apiFail('server-error', res.status);
      }
      return apiOk({ likes: body.likes, likedByMe: body.likedByMe });
    } catch {
      return apiFail('server-error', res.status);   // 2xx 但读不出来：多半已经记上了
    }
  } catch (err) {
    console.warn('[postsService.likePost] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** POST /api/posts/:id/comments */
export async function addComment(id: string, content: string): Promise<ApiResult<PostComment>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/posts/${encodeURIComponent(id)}/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) return failureFromResponse(res);
    try {
      const body = (await res.json()) as PostComment | null;
      if (!body || typeof body !== 'object' || !body.id) return apiFail('server-error', res.status);
      return apiOk(body);
    } catch {
      return apiFail('server-error', res.status);   // 同上
    }
  } catch (err) {
    console.warn('[postsService.addComment] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}
