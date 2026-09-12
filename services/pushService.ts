/**
 * pushService — Capacitor push notification glue.
 *
 * SCAFFOLD. This module wraps `@capacitor/push-notifications` behind a
 * web-safe facade: every native call is loaded via dynamic `import()`
 * and wrapped in try/catch so the web bundle never breaks if the
 * plugin is missing (e.g. running in a desktop browser during `npm
 * run dev`). On non-native platforms, the public functions become
 * graceful no-ops:
 *   - isSupported()          → false
 *   - requestPermission()    → 'unknown'
 *   - register()             → null
 *   - registerWithBackend()  → false
 *   - unregister()           → resolves quietly
 *   - listenForIncoming()    → returns a no-op cleanup function
 *
 * On iOS / Android the same calls hit the real Capacitor plugin and
 * post the device token to POST /api/push/register so the backend can
 * dispatch APNs notifications to it.
 *
 * The real APNs SEND is implemented on the backend in
 * `backend/src/push/apnsClient.ts` (apn-http2, JWT provider auth) and
 * fired via `broadcastToAllUsers` on new posts / announcements. It is a
 * clean no-op until the APNS_* env vars (key, key id, team id, bundle id)
 * are configured. This file only handles the device-side permission +
 * token-handoff dance.
 */

import { fetchAuthed, getCurrentUser, IdentityChangedError } from './authService';

export type PushPermission = 'granted' | 'denied' | 'unknown';
export type PushPlatform = 'ios' | 'android' | 'web';

export interface PushRegistration {
  token: string;
  platform: PushPlatform;
}

export interface PushIncoming {
  title?: string;
  body?: string;
  data?: unknown;
}

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

/**
 * Detect whether we're running inside a Capacitor native shell with
 * the push-notifications plugin available. On web (Vite dev server,
 * browser preview) this returns false and every other method becomes
 * a no-op.
 */
export async function isSupported(): Promise<boolean> {
  return (await probePlatform()) === 'native';
}

/**
 * 平台探测的**三态**结果。
 *
 * `isSupported()` 原来把自身抛异常也算成 false —— 于是「检测失败」和
 * 「确定不是原生环境」分不开，`unregister()` 据此得出「从来没注册过、
 * 一切正常」。检测失败推不出那个结论，所以这里单列一个 'unknown'。
 */
export type PushPlatformProbe = 'native' | 'web' | 'unknown';

export async function probePlatform(): Promise<PushPlatformProbe> {
  try {
    const cap = await import('@capacitor/core').catch(() => null);
    if (!cap) return 'web';
    const native = cap.Capacitor?.isNativePlatform?.();
    if (!native) return 'web';
    // Try to lazy-load the plugin module. If the dependency or its
    // native pair isn't installed, we treat the feature as missing.
    const mod = await import('@capacitor/push-notifications').catch(() => null);
    return mod ? 'native' : 'web';
  } catch {
    /* 探测本身炸了：**不知道**这台设备算什么，不能当成「没注册过」。 */
    return 'unknown';
  }
}

/**
 * 这次操作属于谁（以**登录态**为准 —— fetchAuthed 带的就是它）。
 *
 * 身份守卫原来只在界面层：service 内部 `register()` 要等插件回调、
 * 之后才发 `fetchAuthed`，那一刻账号可能已经换人，等于拿 B 的登录态执行
 * A 的操作（把 A 的令牌注册/撤销到 B 的账号上）。所以这一层自己也要守。
 */
function authIdentity(): string | null {
  try {
    return getCurrentUser()?.id ?? null;
  } catch {
    return null;
  }
}

function detectPlatform(): PushPlatform {
  try {
    // Synchronous access via a require-style dynamic — guarded.
    const plat = (globalThis as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.();
    if (plat === 'ios' || plat === 'android' || plat === 'web') return plat;
  } catch {}
  return 'web';
}

/**
 * Prompt the user for notification permission. On native this opens
 * the system permission dialog. On web (no plugin) we return
 * 'unknown' so the UI can decide whether to show its own onboarding.
 */
export async function requestPermission(): Promise<PushPermission> {
  if (!(await isSupported())) return 'unknown';
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const status = await PushNotifications.requestPermissions();
    if (status.receive === 'granted') return 'granted';
    if (status.receive === 'denied') return 'denied';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Register the device with APNs / FCM and resolve with the resulting
 * token. Resolves null on web or on any failure — callers should
 * treat null as "not registered".
 *
 * Capacitor's plugin is event-based: register() returns void and the
 * token arrives via the 'registration' event. We wrap it in a promise
 * with a 10s timeout so callers don't hang forever in edge cases.
 */
export async function register(): Promise<PushRegistration | null> {
  if (!(await isSupported())) return null;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const platform = detectPlatform();
    return await new Promise<PushRegistration | null>((resolve) => {
      let settled = false;
      const settleOnce = (value: PushRegistration | null): void => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const timeout = setTimeout(() => settleOnce(null), 10_000);

      PushNotifications.addListener('registration', (t: { value: string }) => {
        clearTimeout(timeout);
        settleOnce({ token: t.value, platform });
      }).catch(() => settleOnce(null));

      PushNotifications.addListener('registrationError', () => {
        clearTimeout(timeout);
        settleOnce(null);
      }).catch(() => settleOnce(null));

      PushNotifications.register().catch(() => {
        clearTimeout(timeout);
        settleOnce(null);
      });
    });
  } catch {
    return null;
  }
}

/**
 * Register the device with both the native push service AND our
 * backend. Returns true only when the backend successfully recorded
 * the token. The persisted device token also becomes the source of
 * truth for the on/off toggle in the UI — the caller writes
 * localStorage('amas_push_enabled') alongside this call.
 */
export async function registerWithBackend(expectedOwner?: string | null): Promise<boolean> {
  /**
   * `expectedOwner`：这次操作**属于谁**。
   *
   * 不给的话只能在进函数那一刻取当前身份 —— 可真正最长的那段等待发生在**调用之前**
   * （系统权限弹窗，用户完全可能在那时切账号 / 登出）。调用方在弹窗之前把身份记下来
   * 并传进来，这一层才拦得住「A 点的开关、B 的令牌记到 B 名下」。
   */
  const owner = expectedOwner !== undefined ? expectedOwner : authIdentity();
  if (authIdentity() !== owner) return false;      // 进来时就已经不是那个人了
  try {
    const reg = await register();
    if (!reg) return false;
    /* 等插件回调这段时间里可能换了账号 —— 那就别用 B 的登录态注册 A 的令牌。 */
    if (authIdentity() !== owner) return false;
    const base = apiBase();
    if (!base) return false;
    /* 把发起时的身份也交给 fetchAuthed —— 它内部取令牌那一段还会等，
       账号在那时变了就一个字节都别发（见 authService.FetchAuthedOptions）。 */
    const res = await fetchAuthed(`${base}/api/push/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: reg.token, platform: reg.platform }),
    }, { expectedOwner: owner });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * 关掉推送的结果。**本机清理与服务端撤销分开回报。**
 *
 * 上一版有两处越界（监督在 5908dc4 上指出）：
 *
 * ```
 * removeAllListeners 抛异常被吞掉，界面却一律说「这台设备已停止接收」
 *   —— 监听可能压根没移除；而且移除 JS 监听 ≠ 系统不再展示通知
 * isSupported() 自己抛异常时被当成「非原生、从来没注册过」→ ok: true
 *   —— 检测失败推不出那个结论
 * ```
 *
 * 现在只回报**已知的事实**：
 *
 * ```
 * local.attempted   有没有真的去移除本机监听（平台没探明就没去）
 * local.ok          那次移除成没成
 * ok / reason       服务端那份令牌记录撤没撤掉：
 *                   no-token          拿不到设备令牌，撤销没做
 *                   platform-unknown  平台探测失败，什么都没做，也无从判断
 *                   identity-changed  发请求**之前**换了账号 —— 确定没做
 *                   identity-changed-after-send
 *                                     第一次请求已经发出去，之后（401 刷新期间）
 *                                     换了账号、重发被拦 —— **撤没撤掉不确定**
 *                   not-configured    没有服务端地址
 *                   unauthorized      被拒（登录态可能过期）
 *                   network           请求没回来 —— 撤没撤掉**不确定**
 *                   server-error      服务端拒绝或报错
 * ```
 *
 * 至于「设备还会不会显示通知」，这一层不下结论 —— 系统级开关在设备的系统设置里。
 */
export interface PushLocalCleanup {
  /** 有没有真的去移除本机监听。 */
  attempted: boolean;
  /** 去了并且成功了才是 true。 */
  ok: boolean;
}

export type PushUnregisterReason =
  | 'no-token' | 'platform-unknown' | 'identity-changed' | 'identity-changed-after-send'
  | 'not-configured' | 'unauthorized' | 'network' | 'server-error';

export type PushUnregisterResult =
  | { ok: true; local: PushLocalCleanup }
  | { ok: false; reason: PushUnregisterReason; local: PushLocalCleanup };

/**
 * 失败的那一支。本仓 tsconfig 没开 strictNullChecks，`if (res.ok)` 收窄不了
 * 联合类型（services/apiResult 的 `failed()`、geminiService 的 `aiFailed()`
 * 都是为这个存在的），用同一套写法。
 */
export function unregisterFailed(
  r: PushUnregisterResult,
): r is Extract<PushUnregisterResult, { ok: false }> {
  return r.ok !== true;
}

export async function unregister(expectedOwner?: string | null): Promise<PushUnregisterResult> {
  /* `expectedOwner` 含义同 registerWithBackend：调用方在开始等待之前记下的身份。 */
  const owner = expectedOwner !== undefined ? expectedOwner : authIdentity();
  const platform = await probePlatform();
  const local: PushLocalCleanup = { attempted: false, ok: false };

  if (authIdentity() !== owner) return { ok: false, reason: 'identity-changed', local };

  if (platform === 'unknown') {
    /* 连这台设备算什么都没探明：没去动监听，也无从判断服务端那份。 */
    return { ok: false, reason: 'platform-unknown', local };
  }

  if (platform === 'native') {
    local.attempted = true;
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      await PushNotifications.removeAllListeners();
      local.ok = true;
    } catch {
      local.ok = false;      // 移除失败就是失败，不吞
    }
  }

  if (platform === 'web') {
    /* 这台设备从没走过原生注册流程，拿不到令牌，撤销这件事没做成。 */
    return { ok: false, reason: 'no-token', local };
  }

  if (authIdentity() !== owner) return { ok: false, reason: 'identity-changed', local };

  /* 插件不提供「取当前令牌」，但重新注册一次拿回来的就是同一个 ——
     用它去撤销，就不必把令牌落到本机存储里。 */
  let token: string | null = null;
  try {
    const reg = await register();
    token = reg?.token ?? null;
  } catch {
    token = null;
  }
  /* 拿令牌也要等 —— 回来时账号可能已经换了，那就不能用 B 的登录态发这个请求。 */
  if (authIdentity() !== owner) return { ok: false, reason: 'identity-changed', local };
  if (!token) return { ok: false, reason: 'no-token', local };

  const base = apiBase();
  if (!base) return { ok: false, reason: 'not-configured', local };

  try {
    const res = await fetchAuthed(`${base}/api/push/unregister`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    }, { expectedOwner: owner });
    if (res.ok) return { ok: true, local };
    if (res.status === 401 || res.status === 403) return { ok: false, reason: 'unauthorized', local };
    return { ok: false, reason: 'server-error', local };
  } catch (err) {
    /* 取令牌那一段里换了人 —— 请求没发出去，结果是确定的「没做」，
       不能混进「网络不确定」那一档。 */
    if (err instanceof IdentityChangedError) {
      /* 发送前拦下 = 确定没做；发送后拦下 = 第一次已经出去了，结果不确定。 */
      return {
        ok: false,
        reason: err.firstRequestSent ? 'identity-changed-after-send' : 'identity-changed',
        local,
      };
    }
    /* 请求没回来：可能已经删了，也可能没发出去 —— 结果不确定。 */
    return { ok: false, reason: 'network', local };
  }
}

/**
 * Subscribe to incoming notifications while the app is in the
 * foreground. Returns a cleanup function the caller invokes on
 * unmount. On web this is a no-op that returns a no-op cleanup,
 * so callers don't have to special-case the platform.
 */
export async function listenForIncoming(
  handler: (notif: PushIncoming) => void,
): Promise<() => void> {
  if (!(await isSupported())) return () => { /* noop */ };
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const handle = await PushNotifications.addListener(
      'pushNotificationReceived',
      (notif: { title?: string; body?: string; data?: unknown }) => {
        try {
          handler({ title: notif.title, body: notif.body, data: notif.data });
        } catch {
          /* swallow handler errors so the listener stays alive */
        }
      },
    );
    return () => {
      try {
        // Newer plugin versions return a PluginListenerHandle with .remove()
        (handle as { remove?: () => Promise<void> | void } | undefined)?.remove?.();
      } catch {
        /* noop */
      }
    };
  } catch {
    return () => { /* noop */ };
  }
}
