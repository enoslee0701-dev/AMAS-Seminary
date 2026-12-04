/** 把页面崩溃的报错文字发给学院自己的服务器（不经第三方、不带用户信息）。没配服务器就不发。 */
export function reportError(error: Error, componentStack?: string | null): void {
  const base = String((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
  if (!base) return;
  const where = (componentStack ?? '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 4).join(' < ');
  void fetch(`${base}/api/client-errors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: `${error.name}: ${error.message}`, where }),
  }).catch(() => { /* 上报失败不再打扰用户 */ });
}
