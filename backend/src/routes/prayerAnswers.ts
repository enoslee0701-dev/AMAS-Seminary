import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { activeUserUuid, requireRoomExists, requireRoomMember } from '../middleware/roomAuth.js';
import { prayerWriteLimiter } from '../middleware/rateLimit.js';
import { inspectPrayerText } from '../middleware/textSafety.js';
import { contentTextFilter } from '../live/store.js';
import { emitRoomEvent } from '../realtime/roomEvents.js';
import { getShare } from '../staging/prayerStore.js';
import { isMissingTable } from '../staging/roomSafetyStore.js';
import { ANSWER_NOTE_MAX, updateShareState } from '../staging/prayerAnswerStore.js';

/**
 * 语音房第 2 期 · 代祷「已蒙应允」/「已归档」（设计文档 §5.1 P1：代祷中 / 已蒙应允 / 已归档）。
 *
 *   POST   /api/rooms/:roomId/prayer/shares/:shareId/answered  { note? }  作者：标已蒙应允（可附一句感恩的话）
 *   DELETE /api/rooms/:roomId/prayer/shares/:shareId/answered            作者：改回代祷中
 *   POST   /api/rooms/:roomId/prayer/shares/:shareId/archive             作者或主持：归档（墙上收起来，不删）
 *   DELETE /api/rooms/:roomId/prayer/shares/:shareId/archive             作者或主持：取消归档
 *
 * 「蒙应允了没有」只有作者知道，所以只有作者能标；主持只能归档（整理墙面）。
 * 为它祷告过的人在代祷墙上看到「一起感恩」（GET /prayer 带 answeredAt + didIntercede，不推送）。
 * 表还没建 → 503 NOT_READY。
 */

function fail(res: Response, e: unknown, what: string) {
  if (isMissingTable(e)) return res.status(503).json({ error: 'NOT_READY', message: '「已蒙应允」还没开通（数据表待建）' });
  console.error(`[prayer-answer] ${what} failed:`, (e as Error).message);
  return res.status(502).json({ error: 'UPSTREAM', message: '暂时连不上，请稍后再试' });
}

export function registerPrayerAnswerRoutes(app: Express): void {
  const guards = [requireAuth, requireRoomExists, requireRoomMember, prayerWriteLimiter] as const;

  /** 取出本房的这条代祷，并按要求检查身份；不合格时已回应，返回 null。 */
  const load = async (req: Request, res: Response, who: 'author' | 'author_or_manager') => {
    const me = activeUserUuid(req);
    if (!me) { res.status(401).json({ error: 'User token required.' }); return null; }
    const { roomId, shareId } = req.params;
    const share = await getShare(shareId);
    if (!share || share.roomId !== roomId) { res.status(404).json({ error: 'NOT_FOUND', message: '这条代祷已经不在了' }); return null; }
    const isAuthor = share.userId === me;
    const ok = who === 'author' ? isAuthor : isAuthor || Boolean(req.room?.isManager);
    if (!ok) {
      res.status(403).json({ error: 'FORBIDDEN', message: who === 'author' ? '只有发代祷的人能标「已蒙应允」' : '只有发代祷的人或主持能归档' });
      return null;
    }
    return { me, roomId, shareId };
  };

  app.post('/api/rooms/:roomId/prayer/shares/:shareId/answered', ...guards, async (req: Request, res: Response) => {
    const raw = (req.body ?? {}).note;
    let note: string | null = null;
    if (raw !== undefined && raw !== null && raw !== '') {
      if (typeof raw !== 'string') return res.status(400).json({ error: 'BAD_REQUEST', message: '感恩的话不合法' });
      if ([...raw.trim()].length > ANSWER_NOTE_MAX) return res.status(400).json({ error: 'BAD_REQUEST', message: `感恩的话最多 ${ANSWER_NOTE_MAX} 个字` });
      note = inspectPrayerText(raw, ANSWER_NOTE_MAX * 2).text || null;
      if (note && !contentTextFilter(note)) return res.status(400).json({ error: 'BLOCKED_TEXT', message: '感恩的话里有不合适的词语，请修改' });
    }
    try {
      const ctx = await load(req, res, 'author');
      if (!ctx) return;
      const state = await updateShareState(ctx.shareId, ctx.roomId, ctx.me, { answeredAt: Date.now(), answerNote: note });
      void emitRoomEvent(ctx.roomId, 'prayer.changed', ctx.shareId);
      res.json({ ok: true, ...state });
    } catch (e) { fail(res, e, 'answer'); }
  });

  app.delete('/api/rooms/:roomId/prayer/shares/:shareId/answered', ...guards, async (req: Request, res: Response) => {
    try {
      const ctx = await load(req, res, 'author');
      if (!ctx) return;
      const state = await updateShareState(ctx.shareId, ctx.roomId, ctx.me, { answeredAt: null, answerNote: null });
      void emitRoomEvent(ctx.roomId, 'prayer.changed', ctx.shareId);
      res.json({ ok: true, ...state });
    } catch (e) { fail(res, e, 'unanswer'); }
  });

  const setArchived = (on: boolean) => async (req: Request, res: Response) => {
    try {
      const ctx = await load(req, res, 'author_or_manager');
      if (!ctx) return;
      const state = await updateShareState(ctx.shareId, ctx.roomId, ctx.me, { archivedAt: on ? Date.now() : null });
      void emitRoomEvent(ctx.roomId, 'prayer.changed', ctx.shareId);
      res.json({ ok: true, ...state });
    } catch (e) { fail(res, e, on ? 'archive' : 'unarchive'); }
  };
  app.post('/api/rooms/:roomId/prayer/shares/:shareId/archive', ...guards, setArchived(true));
  app.delete('/api/rooms/:roomId/prayer/shares/:shareId/archive', ...guards, setArchived(false));
}
