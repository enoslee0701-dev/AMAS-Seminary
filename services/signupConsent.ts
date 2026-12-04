// 注册时确认的是哪一版说明、什么时候确认的。
// 现在只记在这台设备上；服务器端的同意记录需要新表（见 BLOCKED.md）。

import { LEGAL, legalTextReady } from '../content/legal';

export function recordSignupConsent(userId: string): void {
  try {
    localStorage.setItem(`amas_signup_consent:${userId}`, JSON.stringify({
      version: LEGAL.version, scope: legalTextReady() ? 'terms+privacy' : 'data-notice', at: new Date().toISOString(),
    }));
  } catch { /* 记不下来不该挡住注册 */ }
}
