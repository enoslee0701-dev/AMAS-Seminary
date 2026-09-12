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

import { fetchAuthed } from './authService';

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
  try {
    const cap = await import('@capacitor/core').catch(() => null);
    if (!cap?.Capacitor?.isNativePlatform?.()) return false;
    // Try to lazy-load the plugin module. If the dependency or its
    // native pair isn't installed, we treat the feature as missing.
    const mod = await import('@capacitor/push-notifications').catch(() => null);
    return Boolean(mod);
  } catch {
    return false;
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
export async function registerWithBackend(): Promise<boolean> {
  try {
    const reg = await register();
    if (!reg) return false;
    const base = apiBase();
    if (!base) return false;
    const res = await fetchAuthed(`${base}/api/push/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: reg.token, platform: reg.platform }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * 关掉推送的结果。
 *
 * 原来这个函数返回 `void`，而且**只移除了本机监听**：服务端那份令牌记录一直
 * 留着（`POST /api/push/unregister` 后端一直都在，只是要带 token）。于是界面
 * 一关开关就当成「以后不会再收到通知」—— 那是一句没有凭据的话，学院端照样
 * 可以往这台设备发。
 *
 * 现在会真去撤销，并把结果如实回报：
 *
 * ```
 * ok: true                  服务端确认删掉了这台设备的令牌（或本机从来没注册过）
 * reason: 'no-token'        拿不到设备令牌，撤销**没做**
 * reason: 'not-configured'  没有服务端地址，撤销没做
 * reason: 'unauthorized'    登录态过期，撤销被拒
 * reason: 'network'         请求没回来 —— **撤销成没成不确定**
 * reason: 'server-error'    服务端拒绝或报错
 * ```
 */
export type PushUnregisterResult =
  | { ok: true }
  | { ok: false; reason: 'no-token' | 'not-configured' | 'unauthorized' | 'network' | 'server-error' };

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

export async function unregister(): Promise<PushUnregisterResult> {
  let native = false;
  try {
    native = await isSupported();
  } catch {
    native = false;
  }

  /* 本机监听先停掉（尽力而为，失败不影响下面的撤销判断）。 */
  if (native) {
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      await PushNotifications.removeAllListeners();
    } catch {
      // best-effort cleanup
    }
  } else {
    /* 非原生环境根本没注册过任何令牌，没有什么可撤销的。 */
    return { ok: true };
  }

  /* 插件不提供「取当前令牌」，但重新注册一次拿回来的就是同一个 ——
     用它去撤销，就不必把令牌落到本机存储里。 */
  let token: string | null = null;
  try {
    const reg = await register();
    token = reg?.token ?? null;
  } catch {
    token = null;
  }
  if (!token) return { ok: false, reason: 'no-token' };

  const base = apiBase();
  if (!base) return { ok: false, reason: 'not-configured' };

  try {
    const res = await fetchAuthed(`${base}/api/push/unregister`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 403) return { ok: false, reason: 'unauthorized' };
    return { ok: false, reason: 'server-error' };
  } catch {
    /* 请求没回来：可能已经删了，也可能没发出去 —— 结果不确定。 */
    return { ok: false, reason: 'network' };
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
