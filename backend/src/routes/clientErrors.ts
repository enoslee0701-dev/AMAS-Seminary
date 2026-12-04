import type { Express } from 'express';
import rateLimit from 'express-rate-limit';
import { safeErrorMessage } from '../realtime/logRedact.js';

const line = (v: unknown, max: number) => safeErrorMessage(typeof v === 'string' ? v.slice(0, max) : '');

/**
 * App 打不开某一页时，把错误本身记进服务器日志。不入库、不发给第三方。
 * 只收报错文字和出错的组件，不收用户信息。每个 IP 每分钟最多 10 条。
 */
export function registerClientErrorRoutes(app: Express): void {
  app.post('/api/client-errors', rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false }), (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (typeof b.message !== 'string' || !b.message) { res.status(400).json({ error: 'message is required' }); return; }
    console.error(JSON.stringify({ t: new Date().toISOString(), level: 'client-error', message: line(b.message, 300), where: line(b.where, 300) }));
    res.status(204).end();
  });
}
