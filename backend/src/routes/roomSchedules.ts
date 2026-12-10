import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { activeUserUuid, requireRoomExists, requireRoomManager, requireRoomMember } from '../middleware/roomAuth.js';
import { roomSafetyLimiter } from '../middleware/rateLimit.js';
import { contentTextFilter } from '../live/store.js';
import { DIRECTORY_THEMES, UNLISTED_THEMES } from '../directory/store.js';
import { getRoom } from '../staging/roomStore.js';
import { isMissingTable } from '../staging/roomSafetyStore.js';
import { createSchedule, deleteSchedule, listListedUpcoming, listRoomSchedules } from '../staging/roomScheduleStore.js';

/**
 * 语音房第 2 期 · 预约（设计文档 §9「预约与开播提醒」；Enos 2026-12-10 批准建表）。
 *
 *   POST   /api/rooms/:roomId/schedules        { title, startsAt, theme, listed }   主持
 *   GET    /api/rooms/:roomId/schedules        本房还没过去的预约                       成员
 *   DELETE /api/rooms/:roomId/schedules/:id    主持
 *   GET    /api/schedules/upcoming?theme=      大厅「即将开始」：愿意显示、没密码、不是宣教分享    登录即可
 *
 * 提醒不靠服务器推送（那要再建订阅表）：App 给「加到日历」，由用户自己的日历提醒。
 * 表还没建（SQL 0028 待执行）时回 503 NOT_READY。
 */

export const SCHEDULE_LIMITS = { titleMax: 40, perRoom: 10, minLeadMs: 60_000, maxAheadMs: 60 * 24 * 60 * 60 * 1000 } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(res: Response, e: unknown, what: string) {
  if (isMissingTable(e)) return res.status(503).json({ error: 'NOT_READY', message: '预约还没开通（数据表待建）' });
  console.error(`[schedules] ${what} failed:`, (e as Error).message);
  return res.status(502).json({ error: 'UPSTREAM', message: '暂时连不上，请稍后再试' });
}

export function registerRoomScheduleRoutes(app: Express) {
  app.post('/api/rooms/:roomId/schedules', requireAuth, requireRoomExists, requireRoomManager, roomSafetyLimiter,
    async (req: Request, res: Response) => {
      const me = activeUserUuid(req);
      if (!me) return res.status(401).json({ error: 'User token required.' });
      const b = (req.body ?? {}) as { title?: unknown; startsAt?: unknown; theme?: unknown; listed?: unknown };
      const title = typeof b.title === 'string' ? b.title.trim() : '';
      const startsAt = Number(b.startsAt);
      const theme = String(b.theme ?? '');
      const now = Date.now();
      if (!title || [...title].length > SCHEDULE_LIMITS.titleMax) {
        return res.status(400).json({ error: 'BAD_REQUEST', message: `名称要 1–${SCHEDULE_LIMITS.titleMax} 个字` });
      }
      if (!contentTextFilter(title)) return res.status(400).json({ error: 'BLOCKED_TEXT', message: '名称里有不合适的词语，请修改' });
      if (!(DIRECTORY_THEMES as readonly string[]).includes(theme)) return res.status(400).json({ error: 'BAD_REQUEST', message: '主题不合法' });
      if (!Number.isFinite(startsAt) || startsAt < now + SCHEDULE_LIMITS.minLeadMs || startsAt > now + SCHEDULE_LIMITS.maxAheadMs) {
        return res.status(400).json({ error: 'BAD_TIME', message: '时间要在现在之后、60 天以内' });
      }
      // 宣教分享从不在大厅显示
      const listed = b.listed === true && !UNLISTED_THEMES.has(theme);
      try {
        const upcoming = (await listRoomSchedules(req.params.roomId, now)).filter(s => s.startsAt > now);
        if (upcoming.length >= SCHEDULE_LIMITS.perRoom) {
          return res.status(409).json({ error: 'TOO_MANY', message: `一个房间最多先排 ${SCHEDULE_LIMITS.perRoom} 场` });
        }
        const schedule = await createSchedule({ roomId: req.params.roomId, theme, title, startsAt, listed, createdBy: me });
        res.json({ ok: true, schedule });
      } catch (e) { fail(res, e, 'create'); }
    });

  app.get('/api/rooms/:roomId/schedules', requireAuth, requireRoomExists, requireRoomMember, async (req: Request, res: Response) => {
    try {
      res.json({ schedules: await listRoomSchedules(req.params.roomId) });
    } catch (e) { fail(res, e, 'list'); }
  });

  app.delete('/api/rooms/:roomId/schedules/:id', requireAuth, requireRoomExists, requireRoomManager, roomSafetyLimiter,
    async (req: Request, res: Response) => {
      if (!UUID.test(req.params.id)) return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
      try {
        await deleteSchedule(req.params.roomId, req.params.id);
        res.json({ ok: true });
      } catch (e) { fail(res, e, 'delete'); }
    });

  app.get('/api/schedules/upcoming', requireAuth, async (req: Request, res: Response) => {
    const theme = typeof req.query.theme === 'string' && (DIRECTORY_THEMES as readonly string[]).includes(req.query.theme)
      ? req.query.theme : undefined;
    try {
      const rows = (await listListedUpcoming(Date.now(), theme)).filter(s => !UNLISTED_THEMES.has(s.theme));
      // 有密码的房间不在大厅列预约（与「正在进行」同一条规矩）；房间不在了的也不列
      const out = [];
      for (const s of rows) {
        const room = await getRoom(s.roomId);
        if (room && !room.passwordHash) out.push(s);
      }
      res.json({ schedules: out });
    } catch (e) { fail(res, e, 'upcoming'); }
  });
}
