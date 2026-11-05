/**
 * authService — frontend wrapper around the backend /api/auth/* endpoints.
 *
 * Responsibilities:
 *   - Persist access + refresh tokens (and the cached public user) in
 *     localStorage so the user stays logged in across reloads.
 *   - Provide a `fetchAuthed()` helper that automatically attaches the
 *     bearer header and retries once after refreshing on a 401.
 *   - Pro-actively refresh the access token when it's within
 *     REFRESH_LEEWAY_SEC of expiry, using a singleton in-flight promise
 *     so concurrent callers don't race.
 *
 * Tokens are kept in localStorage rather than cookies because the app is
 * shipped as a Capacitor WebView (no SameSite cookie story) and as a
 * static SPA — both contexts need explicit bearer auth on every request.
 */

import {
  supabaseEnabled, supabase, currentSession, accessToken as sbAccessToken,
  fetchProfile, fetchRoles,
} from './supabaseAuth';

/**
 * AUTH-M2 · 统一身份适配
 *
 * 配置了 Supabase（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）时，本模块内部
 * 全部改走 Supabase Auth；**对外签名一字未改**，因此 16 个业务文件零改动。
 * 未配置时继续走 legacy 自签流程 —— 迁移期两条链路互不兜底（AUTH-M1 §4）。
 *
 * ★ 普通 student 不要求 MFA：这里不做任何 aal 检查。
 */

/** 把 Supabase 会话转成 App 既有的 PublicUser 形状（不新建第二套身份）。 */
async function toPublicUserFromSupabase(userId: string, email: string): Promise<PublicUser> {
  const [prof, roles] = await Promise.all([fetchProfile(userId), fetchRoles()]);
  const meta = (await supabase().auth.getUser()).data.user?.user_metadata ?? {};
  return {
    id: userId,
    email,
    name: prof?.display_name || (meta.display_name as string | undefined) || email.split('@')[0],
    // 展示用途；授权一律由服务端判定（工程规则 R-2）
    role: roles.some(r => ['registrar', 'academic_admin', 'super_admin'].includes(r)) ? 'admin' : 'student',
    createdAt: Date.now(),
  };
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: 'student' | 'admin';
  createdAt: number;
  degree?: string;
  avatar?: string;
  bio?: string;
}

// AUTH-M7：原 IssuedTokens 接口已删除 —— 后端不再签发 accessToken/refreshToken。
// Supabase 会话由其客户端 SDK 持有与刷新，本模块不再落盘任何自签 token。

const STORAGE_KEYS = {
  access: 'amas_access_token',
  refresh: 'amas_refresh_token',
  user: 'amas_user',
} as const;

const REFRESH_LEEWAY_SEC = 60; // refresh when ≤ 60s remain

function apiBase(): string {
  // Vite injects VITE_*-prefixed env vars at build time.
  const base = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL;
  return (base ?? '').replace(/\/+$/, '');
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    /* localStorage disabled — degrade silently */
  }
}

function clear(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.access);
    localStorage.removeItem(STORAGE_KEYS.refresh);
    localStorage.removeItem(STORAGE_KEYS.user);
  } catch {
    /* noop */
  }
}

/**
 * Decode a JWT payload without verifying signature. We only use this to
 * read `exp` so we know when to proactively refresh — the server still
 * verifies signature on every protected call.
 */
function decodeExp(token: string): number | null {
  try {
    const [, payload] = token.split('.');
    if (!payload) return null;
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json.exp === 'number' ? json.exp : null;
  } catch {
    return null;
  }
}

/**
 * Stored tokens — strings for convenience. We re-decode `exp` on the fly
 * rather than persisting it separately so the JWT remains the single
 * source of truth.
 */
function loadTokens(): { access: string | null; refresh: string | null } {
  return {
    access: read<string>(STORAGE_KEYS.access),
    refresh: read<string>(STORAGE_KEYS.refresh),
  };
}

export function getAccessToken(): string | null {
  return read<string>(STORAGE_KEYS.access);
}

export function getRefreshToken(): string | null {
  return read<string>(STORAGE_KEYS.refresh);
}

export function getCurrentUser(): PublicUser | null {
  return read<PublicUser>(STORAGE_KEYS.user);
}

export interface AuthApiError extends Error {
  status: number;
  data?: unknown;
}

function makeError(status: number, message: string, data?: unknown): AuthApiError {
  const e = new Error(message) as AuthApiError;
  e.status = status;
  e.data = data;
  return e;
}

async function postJson<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const base = apiBase();
  if (!base) {
    throw makeError(0, '后端地址未配置 (VITE_API_BASE_URL).');
  }
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* keep null */ }
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string')
      ? (data as { error: string }).error
      : `请求失败 (HTTP ${res.status}).`;
    throw makeError(res.status, msg, data);
  }
  return data as T;
}

async function getJson<T>(path: string, headers: Record<string, string> = {}): Promise<T> {
  const base = apiBase();
  if (!base) throw makeError(0, '后端地址未配置 (VITE_API_BASE_URL).');
  const res = await fetch(`${base}${path}`, {
    method: 'GET',
    headers,
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* keep null */ }
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string')
      ? (data as { error: string }).error
      : `请求失败 (HTTP ${res.status}).`;
    throw makeError(res.status, msg, data);
  }
  return data as T;
}

async function patchJson<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const base = apiBase();
  if (!base) throw makeError(0, '后端地址未配置 (VITE_API_BASE_URL).');
  const res = await fetch(`${base}${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* keep null */ }
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string')
      ? (data as { error: string }).error
      : `请求失败 (HTTP ${res.status}).`;
    throw makeError(res.status, msg, data);
  }
  return data as T;
}

// --- Public API --------------------------------------------------------------

function requireSupabase(): never {
  // AUTH-M7：后端已不再提供 /api/auth/{register,login,refresh,change-password,logout}。
  // Supabase Auth 是唯一 user 认证来源；未配置就是**不能用**，
  // 而不是悄悄回落到一条已经不存在的链路上（那只会拿到一堆 404）。
  throw makeError(
    503,
    'Supabase 未配置（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）。' +
    'AUTH-M7 之后本应用只支持 Supabase Auth 登录。',
  );
}

export async function register(email: string, password: string, name: string): Promise<PublicUser> {
  if (supabaseEnabled) {
    const { data, error } = await supabase().auth.signUp({
      email, password, options: { data: { display_name: name } },
    });
    if (error) throw makeError(400, error.message);
    const u = data.user;
    if (!u) throw makeError(400, '注册未完成，请检查邮箱确认邮件。');
    const pub = await toPublicUserFromSupabase(u.id, u.email ?? email);
    write(STORAGE_KEYS.user, pub);
    return pub;
  }
  requireSupabase();
}

export async function login(email: string, password: string): Promise<PublicUser> {
  if (supabaseEnabled) {
    const { data, error } = await supabase().auth.signInWithPassword({ email, password });
    if (error) throw makeError(401, error.message);
    const u = data.user;
    if (!u) throw makeError(401, '登录失败。');
    const pub = await toPublicUserFromSupabase(u.id, u.email ?? email);
    write(STORAGE_KEYS.user, pub);
    return pub;
  }
  requireSupabase();
}

export async function me(): Promise<PublicUser> {
  if (supabaseEnabled) {
    const sess = await currentSession();
    if (!sess?.user) throw makeError(401, '未登录。');
    const pub = await toPublicUserFromSupabase(sess.user.id, sess.user.email ?? '');
    write(STORAGE_KEYS.user, pub);
    return pub;
  }
  const access = getAccessToken();
  if (!access) throw makeError(401, '未登录。');
  const result = await getJson<{ user: PublicUser }>('/api/auth/me', {
    authorization: `Bearer ${access}`,
  });
  write(STORAGE_KEYS.user, result.user);
  return result.user;
}

/**
 * Update the current user's profile (name/degree/bio/avatar). Persists the
 * fresh `PublicUser` to localStorage so the rest of the app — which reads
 * `amas_user` on mount — picks up the change on next render.
 *
 * Throws on network errors / 4xx so callers can surface a toast and fall
 * back to a local-only state if needed.
 */
export async function updateMe(patch: {
  name?: string;
  degree?: string;
  bio?: string;
  avatar?: string;
}): Promise<PublicUser> {
  const access = getAccessToken();
  if (!access) throw makeError(401, '未登录。');
  const result = await patchJson<{ user: PublicUser }>('/api/auth/me', patch, {
    authorization: `Bearer ${access}`,
  });
  write(STORAGE_KEYS.user, result.user);
  return result.user;
}

/**
 * Change the current user's password. Requires a valid access token.
 * Returns true on success, false on 401 (wrong old password), throws on
 * other errors (network, 400 validation, etc.).
 */
export async function changePassword(oldPassword: string, newPassword: string): Promise<boolean> {
  const access = getAccessToken();
  if (!access) throw makeError(401, '未登录。');
  try {
    await postJson<{ ok: true }>('/api/auth/change-password', { oldPassword, newPassword }, {
      authorization: `Bearer ${access}`,
    });
    return true;
  } catch (err: any) {
    if (err?.status === 401) return false;
    throw err;
  }
}

export async function logout(): Promise<void> {
  if (supabaseEnabled) {
    try { await supabase().auth.signOut(); } catch { /* 即使网络失败也要清本地 */ }
    clear();
    return;
  }
  // AUTH-M7：不再有服务端 logout 端点可调（会话由 Supabase 管理）。
  // 未配置 Supabase 时也要能清本地状态，因此这里不抛错，只清理。
  clear();
}

// --- Refresh: shared singleton promise so concurrent callers don't race ------

let refreshInFlight: Promise<string | null> | null = null;

async function performRefresh(): Promise<string | null> {
  // AUTH-M7：后端不再签发 token，也就没有可刷新的东西。
  // Supabase 会话由其客户端 SDK 自动刷新（见 supabaseAuth.ts），
  // 这条路径只在未配置 Supabase 时被走到 —— 此时没有会话，返回 null。
  try {
    clear();
    return null;
  } catch {
    clear();
    return null;
  }
}

/**
 * Refresh the access token, deduplicating concurrent requests. Returns
 * the new access token, or null on failure.
 */
export function refresh(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = performRefresh().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

/**
 * Return a usable access token, proactively refreshing if it's within
 * REFRESH_LEEWAY_SEC of expiring.
 */
async function ensureFreshAccessToken(): Promise<string | null> {
  // Supabase 客户端自带过期前自动刷新，这里直接取当前会话即可
  if (supabaseEnabled) return sbAccessToken();
  const access = getAccessToken();
  if (!access) return null;
  const exp = decodeExp(access);
  const nowSec = Math.floor(Date.now() / 1000);
  if (exp !== null && exp - nowSec > REFRESH_LEEWAY_SEC) {
    return access;
  }
  return refresh();
}

/**
 * fetch() wrapper that attaches the bearer access token and transparently
 * retries once after a refresh on 401. Use this for all authed calls to
 * the backend.
 */
/**
 * 身份在请求过程中变了。
 *
 * `firstRequestSent` 必须分清 —— 这决定调用方能不能说「确定没做」：
 *
 * ```
 * false  还没发出去就拦下了     → 确定没做
 * true   第一次已经发出去（401 后刷新期间换的人，重发被拦）
 *        → 服务端收没收到、处理没处理**不确定**，不许说成「一个字节都没发」
 * ```
 */
export class IdentityChangedError extends Error {
  constructor(
    public expectedOwner: string | null,
    public actualOwner: string | null,
    public firstRequestSent: boolean = false,
  ) {
    super(firstRequestSent
      ? 'identity changed after the first authed request was sent'
      : 'identity changed before the authed request was sent');
    this.name = 'IdentityChangedError';
  }
}

export interface FetchAuthedOptions {
  /**
   * 调用方**发起这次操作时**的身份。给了就在真正发请求之前再核一次：
   * 不一致就抛 `IdentityChangedError`，一个字节都不发。
   *
   * 为什么需要它：`fetchAuthed` 自己内部有两段等待 ——
   * `ensureFreshAccessToken()`（Supabase 路径要 await SDK 取会话；本地路径过期时
   * await refresh()）和 401 之后的 refresh + 重发。账号要是在这两段里变了，
   * 请求仍会带着**那一刻取到的**令牌发出去：Supabase 路径下取到的就是**新账号**的
   * 令牌，于是 A 发起的操作被当成 B 执行（实测见
   * tests/services/fetchAuthedIdentityWindow.test.ts）。
   * 调用方在调用**之前**的守卫挡不住这一段。
   */
  expectedOwner?: string | null;
}

/**
 * **一次**读出令牌与身份 —— 两者必须出自同一份快照。
 *
 * 原来是 `await 取令牌` 之后再 `await 读身份`：中间还能再换一次人。
 * 实测反例（监督在 f626278 上指出）：等待中先变 B（这一刻取到 B 的令牌）、
 * 随即晃回 A —— 第二次读身份看到的是 A，检查放行，可 header 里带的是 B 的令牌。
 * 现在 Supabase 路径只读一次 `currentSession()`，令牌与 `user.id` 都从它来。
 */
async function authSnapshot(): Promise<{ access: string | null; owner: string | null }> {
  if (supabaseEnabled) {
    try {
      const sess = (await currentSession()) as
        { access_token?: string | null; user?: { id?: string } } | null;
      return { access: sess?.access_token ?? null, owner: sess?.user?.id ?? null };
    } catch {
      return { access: null, owner: null };
    }
  }
  /* 本机令牌这条路同样要**成对读**：
     原来是 `await ensureFreshAccessToken()` 之后才读身份 —— 中间隔着一个 await，
     令牌可能是 B 的、身份已经换回 A，`expectedOwner: A` 就会放行 B 的令牌
     （实测反例见 tests/services/fetchAuthedLocalSnapshot.test.ts）。
     现在令牌与身份在**同一个同步块**里读：还够新就直接用这一对；
     要刷新才 await，回来之后再同步读一对。 */
  const token = getAccessToken();
  const ownerNow = getCurrentUser()?.id ?? null;
  if (token) {
    const exp = decodeExp(token);
    const nowSec = Math.floor(Date.now() / 1000);
    /* ⚠ 判据必须跟旧的 ensureFreshAccessToken 一模一样：**exp 解不出来（null）
       也要走刷新**，不能当成「还能用」。上一版写成 `exp === null || 还够新`，
       等于把坏掉 / 无 exp 的令牌照发出去 —— 那是为了同快照而放宽了令牌可用性
       （监督在 ad6ce8b 上指出）。只有「解得出 exp 且离过期还远」才直接用。 */
    if (exp !== null && exp - nowSec > REFRESH_LEEWAY_SEC) {
      return { access: token, owner: ownerNow };
    }
  }
  /* 到这里要么没令牌、要么解不出 exp / 快过期 —— 走刷新
     （本版 performRefresh 恒 clear() 并返回 null，见 AUTH-M7 注释）。 */
  const refreshed = token ? await refresh() : null;
  /* ⚠ 刷新失败时 clear() 会把本机缓存的那份用户也删掉 —— 那是**我们自己**擦的，
     不是用户换了账号。所以身份读不到时回落到进函数时读到的那一个，
     免得把「令牌失效」误报成「身份变了」。真换了人（读到另一个 id）照样拦。 */
  const ownerAfter = getCurrentUser()?.id ?? ownerNow;
  return { access: refreshed, owner: ownerAfter };
}

function assertSameOwner(
  opts: FetchAuthedOptions | undefined,
  snapshotOwner: string | null,
  firstRequestSent: boolean,
): void {
  if (!opts || opts.expectedOwner === undefined) return;
  if (snapshotOwner !== opts.expectedOwner) {
    throw new IdentityChangedError(opts.expectedOwner ?? null, snapshotOwner, firstRequestSent);
  }
}

/**
 * 当前会话的 access token（与 fetchAuthed 同一份快照来源）。
 * 给设不了 Authorization 头的场合用 —— 目前是 Gemini Live 的 WS 握手（#42）。
 */
export async function currentAccessToken(): Promise<string | null> {
  return (await authSnapshot()).access;
}

export async function fetchAuthed(
  input: RequestInfo | URL,
  init: RequestInit = {},
  opts?: FetchAuthedOptions,
): Promise<Response> {
  /* 令牌与身份出自同一份快照 —— 中间不再留「又换回来」的缝。 */
  const first = await authSnapshot();
  assertSameOwner(opts, first.owner, false);      // 还没发出去 → 拦下就是「确定没做」
  const headers = new Headers(init.headers ?? {});
  if (first.access) headers.set('authorization', `Bearer ${first.access}`);
  let res = await fetch(input, { ...init, headers });
  if (res.status !== 401) return res;

  // 401 — try a single refresh + retry.
  const access = await refresh();
  if (!access) return res; // give the original 401 back to the caller
  /* 到这里**第一次请求已经发出去了**：重发要拦，但结果只能算「不确定」，
     所以带上 firstRequestSent=true，让调用方分得开。 */
  const retrySnapshot = await authSnapshot();
  assertSameOwner(opts, retrySnapshot.owner, true);
  const retryHeaders = new Headers(init.headers ?? {});
  retryHeaders.set('authorization', `Bearer ${retrySnapshot.access ?? access}`);
  res = await fetch(input, { ...init, headers: retryHeaders });
  return res;
}

/** Test-only helper: forcibly clear stored tokens. */
export function _resetAuthForTests(): void {
  clear();
}
