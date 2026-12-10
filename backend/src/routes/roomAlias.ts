import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { activeUserUuid, requireRoomExists, requireRoomHost, requireRoomMember } from '../middleware/roomAuth.js';
import { roomSafetyLimiter } from '../middleware/rateLimit.js';
import { ALIAS_ERROR_TEXT, aliasStore } from '../rooms/aliases.js';

/**
 * 宣教分享房 · 安全模式与台上化名（V-DEC5）。规则见 rooms/aliases.ts。
 *
 *   POST /api/rooms/:roomId/safety   { on }        房主：声明 / 关掉本房安全模式（关掉时化名全部作废）
 *   GET  /api/rooms/:roomId/alias                  成员：本房是否安全模式、我的化名
 *   POST /api/rooms/:roomId/alias    { alias }     成员：设化名；alias = null 不用化名
 *
 * 全部只在内存，不写数据库。显示名在在线名单、公屏、语音里统一换（roomPresence.ts / live.ts / voice.ts）。
 */
export function registerRoomAliasRoutes(app: Express) {
  const member = [requireAuth, requireRoomExists, requireRoomMember];

  app.post('/api/rooms/:roomId/safety', requireAuth, requireRoomExists, requireRoomHost, roomSafetyLimiter, (req: Request, res: Response) => {
    const on = (req.body ?? {}).on;
    if (typeof on !== 'boolean') return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    aliasStore.setSafety(req.params.roomId, on);
    res.json({ ok: true, safety: on });
  });

  app.get('/api/rooms/:roomId/alias', ...member, (req: Request, res: Response) => {
    const me = activeUserUuid(req)!;
    const { roomId } = req.params;
    res.json({ safety: aliasStore.isSafety(roomId), alias: aliasStore.aliasOf(roomId, me) });
  });

  app.post('/api/rooms/:roomId/alias', ...member, roomSafetyLimiter, (req: Request, res: Response) => {
    const me = activeUserUuid(req);
    if (!me) return res.status(401).json({ error: 'User token required.' });
    const raw = (req.body ?? {}).alias;
    const r = aliasStore.setAlias(req.params.roomId, me, raw === null ? null : raw);
    if (!r.ok) return res.status(r.code === 'NOT_SAFETY' ? 403 : 400).json({ error: r.code, message: ALIAS_ERROR_TEXT[r.code] });
    res.json({ ok: true, alias: r.alias });
  });
}
