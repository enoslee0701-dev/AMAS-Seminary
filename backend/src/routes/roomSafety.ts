import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import { requireAuth } from '../middleware/auth.js';
import {
  activeUserUuid, requireRoomExists, requireRoomManager, requireRoomMember, isMember, roleOf, removeMember,
} from '../middleware/roomAuth.js';
import { roomSafetyLimiter } from '../middleware/rateLimit.js';
import { clearPresence } from '../rooms/presence.js';
import { stageStore } from '../stage/store.js';
import { removedFromSession } from './stage.js';
import {
  BAN_DAYS, REPORT_DETAIL_MAX, ROOM_REPORT_KINDS, ROOM_REPORT_REASONS, isMissingTable,
  banFromRoom, createRoomReport, listRoomBans, listRoomReports, unbanFromRoom,
  type RoomReportKind, type RoomReportReason,
} from '../staging/roomSafetyStore.js';

/**
 * 语音房 2.0 第 2 期 · 举报与房间黑名单（设计文档 §6.9；Enos 2026-12-10 批准建表）。
 *
 *   POST   /api/rooms/:roomId/reports          { targetUserId, kind, reason, detail? }   任何成员
 *   GET    /api/rooms/:roomId/reports          主持（房主 / 同工）；不含举报人
 *   POST   /api/rooms/:roomId/bans             { userId, days: 1|7|30|null }              主持；不能拉黑房主 / 同工 / 自己
 *   DELETE /api/rooms/:roomId/bans/:userId     主持
 *   GET    /api/rooms/:roomId/bans             主持
 *
 * 拉黑 = 记进黑名单 + 当场移出本场（与「移出本场聚会」同一条路：台上状态、语音断开、成员关系、在线名单）。
 * 进房（rooms.ts 的 join）查黑名单，期限内进不来。
 * 两张表还没建（SQL 草稿待 Enos 执行）时，这些接口回 503 NOT_READY，不假装成功。
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 24 * 60 * 60 * 1000;
const uid = () => crypto.randomBytes(9).toString('hex');

function fail(res: Response, e: unknown, what: string) {
  if (isMissingTable(e)) {
    return res.status(503).json({ error: 'NOT_READY', message: '举报和拉黑还没开通（数据表待建）' });
  }
  console.error(`[room-safety] ${what} failed:`, (e as Error).message);
  return res.status(502).json({ error: 'UPSTREAM', message: '暂时连不上，请稍后再试' });
}

export function registerRoomSafetyRoutes(app: Express) {
  const member = [requireAuth, requireRoomExists, requireRoomMember];
  const manager = [requireAuth, requireRoomExists, requireRoomManager];

  app.post('/api/rooms/:roomId/reports', ...member, roomSafetyLimiter, async (req: Request, res: Response) => {
    const me = activeUserUuid(req);
    if (!me) return res.status(401).json({ error: 'User token required.' });
    const { roomId } = req.params;
    const body = (req.body ?? {}) as { targetUserId?: unknown; kind?: unknown; reason?: unknown; detail?: unknown };
    const target = typeof body.targetUserId === 'string' ? body.targetUserId : '';
    const kind = String(body.kind ?? 'other') as RoomReportKind;
    const reason = String(body.reason ?? 'other') as RoomReportReason;
    const detail = typeof body.detail === 'string' ? body.detail.trim() : '';
    if (!UUID.test(target) || !ROOM_REPORT_KINDS.includes(kind) || !ROOM_REPORT_REASONS.includes(reason)
      || detail.length > REPORT_DETAIL_MAX) {
      return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    }
    if (target === me) return res.status(400).json({ error: 'BAD_REQUEST', message: '不能举报自己' });
    try {
      // 只收「在这个房间出现过的人」：房主、成员、本场被移出的人。防止往表里塞任意 id。
      const known = target === req.room?.hostUserId || removedFromSession(roomId, target) || await isMember(roomId, target);
      if (!known) return res.status(404).json({ error: 'NOT_FOUND', message: '这个人不在本房' });
      const created = await createRoomReport({
        id: uid(), roomId, targetUuid: target, reporterUuid: me, kind, reason, detail: detail || null,
      });
      res.json({ ok: true, created });
    } catch (e) { fail(res, e, 'report'); }
  });

  app.get('/api/rooms/:roomId/reports', ...manager, async (req: Request, res: Response) => {
    try {
      res.json({ reports: await listRoomReports(req.params.roomId) });
    } catch (e) { fail(res, e, 'list reports'); }
  });

  app.post('/api/rooms/:roomId/bans', ...manager, roomSafetyLimiter, async (req: Request, res: Response) => {
    const me = activeUserUuid(req);
    if (!me) return res.status(401).json({ error: 'User token required.' });
    const { roomId } = req.params;
    const body = (req.body ?? {}) as { userId?: unknown; days?: unknown };
    const target = typeof body.userId === 'string' ? body.userId : '';
    const days = body.days === null ? null : Number(body.days);
    if (!UUID.test(target) || !BAN_DAYS.includes(days)) {
      return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    }
    if (target === me) return res.status(400).json({ error: 'BAD_REQUEST', message: '不能拉黑自己' });
    try {
      if (target === req.room?.hostUserId || (await roleOf(roomId, target)) === 'moderator') {
        return res.status(403).json({ error: 'FORBIDDEN', message: '不能拉黑房主或同工' });
      }
      const until = days === null ? null : Date.now() + days * DAY;
      await banFromRoom({ roomId, userUuid: target, bannedBy: me, until });
      // 当场移出：台上状态（语音断开由副作用负责）+ 成员关系 + 在线名单
      stageStore.apply(roomId, { userId: me, isManager: true }, { type: 'remove_from_room', userId: target });
      try {
        await removeMember(roomId, target);
        await clearPresence(roomId, target);
      } catch (e) {
        console.error('[room-safety] remove after ban failed:', (e as Error).message);
      }
      res.json({ ok: true, until });
    } catch (e) { fail(res, e, 'ban'); }
  });

  app.delete('/api/rooms/:roomId/bans/:userId', ...manager, roomSafetyLimiter, async (req: Request, res: Response) => {
    const target = req.params.userId;
    if (!UUID.test(target)) return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    try {
      await unbanFromRoom(req.params.roomId, target);
      // 本场的「已移出」在内存里，解除黑名单不改它：这一场仍进不来，下一场可以。
      res.json({ ok: true, stillOutThisSession: removedFromSession(req.params.roomId, target) });
    } catch (e) { fail(res, e, 'unban'); }
  });

  app.get('/api/rooms/:roomId/bans', ...manager, async (req: Request, res: Response) => {
    try {
      res.json({ bans: await listRoomBans(req.params.roomId) });
    } catch (e) { fail(res, e, 'list bans'); }
  });
}
