/**
 * 一门课的网页链接：`<网站>/?course=<课程编号>`。别人打开后直接进到这门课。
 *
 * 安装包里的页面地址（capacitor://localhost 之类）发给别人是打不开的，
 * 所以原生端只有配了 VITE_PUBLIC_WEB_URL 才有链接；没有就返回 null，界面不提供「复制链接」。
 */
const PARAM = 'course';

function webBase(): string | null {
  const configured = String(((import.meta as unknown as { env?: Record<string, unknown> }).env?.VITE_PUBLIC_WEB_URL) ?? '').trim();
  if (/^https?:\/\//.test(configured)) return configured.replace(/\/+$/, '');
  const native = document.documentElement.classList.contains('native-shell')
    || Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
  return !native && /^https?:$/.test(window.location.protocol) ? window.location.origin : null;
}

export function courseLink(courseId: string): string | null {
  const base = webBase();
  return base ? `${base}/?${PARAM}=${encodeURIComponent(courseId)}` : null;
}

/** 从别人发来的链接打开时，取出课程编号，并从地址栏抹掉（刷新不会反复跳）。 */
export function takeLinkedCourseId(): string | null {
  const url = new URL(window.location.href);
  const id = url.searchParams.get(PARAM);
  if (!id) return null;
  url.searchParams.delete(PARAM);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  return id;
}
