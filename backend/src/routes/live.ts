import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { activeUserUuid, requireRoomExists, requireRoomMember, roleOf } from '../middleware/roomAuth.js';
import { readPresence } from '../rooms/presence.js';
import { aliasStore } from '../rooms/aliases.js';
import { liveStore, type LiveActor, type LiveErrorCode, type LiveResult } from '../live/store.js';

/**
 * 语音房 2.0 · 公屏 / 回应 / 提问 / 本场禁言接口（V-06）。设计文档 §6.6、§6.8、§7.7。
 *
 *   GET    /api/rooms/:roomId/live/recent                最近 100 条公屏 + 提问 + 近 1 分钟回应 + 我是否被禁言
 *   POST   /api/rooms/:roomId/live/chat                  { text }
 *   DELETE /api/rooms/:roomId/live/chat/:id              本人或主持
 *   POST   /api/rooms/:roomId/live/react                 { kind }
 *   POST   /api/rooms/:roomId/live/questions             { text, anonymous }
 *   POST   /api/rooms/:roomId/live/questions/:id/upvote  { on }
 *   POST   /api/rooms/:roomId/live/questions/:id/answered { answered }   主持
 *   DELETE /api/rooms/:roomId/live/questions/:id         本人或主持
 *   POST   /api/rooms/:roomId/live/ban                   { userId, banned }  主持；不能禁言房主 / 同工
 *
 * 守卫：登录 → 房间存在 → 是成员（被移出本场的人已不是成员）。全部只在内存（live/store.ts），不写数据库。
 * 实时：同一条房间事件流的 `live` 事件（roomStream.ts）。
 */

const STATUS: Record<LiveErrorCode, number> = {
  EMPTY: 400, TOO_LONG: 400, BAD_REQUEST: 400, BLOCKED_TEXT: 422, RATE_LIMITED: 429,
  BANNED: 403, FORBIDDEN: 403, NOT_FOUND: 404,
};

const SWEEP_MS = 30_000;
const MAX_ID = 64;

function actorOf(req: Request): LiveActor {
  return { userId: activeUserUuid(req)!, isManager: Boolean(req.room?.isManager) };
}

/** 发送时的显示名从在线名单取（与房间成员列表同源）；取不到就留空，客户端写「弟兄姊妹」。 */
async function withName(roomId: string, actor: LiveActor): Promise<LiveActor> {
  // 宣教分享房化名：公屏人人看得到，一律用带标记的化名、不带头像
  const alias = aliasStore.aliasOf(roomId, actor.userId);
  if (alias) return { ...actor, name: `${alias}（化名）`, avatar: null };
  try {
    const me = (await readPresence(roomId)).find(p => p.userId === actor.userId);
    return me ? { ...actor, name: me.name || null, avatar: me.avatar ?? null } : actor;
  } catch {
    return actor;
  }
}

function reply<T>(res: Response, r: LiveResult<T>, shape: (v: T) => unknown) {
  if (!r.ok) return res.status(STATUS[r.code]).json({ error: r.code, message: r.message });
  return res.json(shape(r.value));
}

const idParam = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= MAX_ID ? v : null);

let sweeper: NodeJS.Timeout | null = null;

export function registerLiveRoutes(app: Express): void {
  const guards = [requireAuth, requireRoomExists, requireRoomMember] as const;
  const base = '/api/rooms/:roomId/live';

  app.get(`${base}/recent`, ...guards, (req: Request, res: Response) => {
    res.json(liveStore.recent(req.params.roomId, actorOf(req)));
  });

  app.post(`${base}/chat`, ...guards, async (req: Request, res: Response) => {
    const { roomId } = req.params;
    const actor = await withName(roomId, actorOf(req));
    reply(res, liveStore.chat(roomId, actor, req.body?.text), message => ({ message }));
  });

  app.delete(`${base}/chat/:id`, ...guards, (req: Request, res: Response) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    reply(res, liveStore.deleteChat(req.params.roomId, actorOf(req), id), () => ({ ok: true }));
  });

  app.post(`${base}/react`, ...guards, (req: Request, res: Response) => {
    reply(res, liveStore.react(req.params.roomId, actorOf(req).userId, req.body?.kind), reactions => ({ reactions }));
  });

  app.post(`${base}/questions`, ...guards, async (req: Request, res: Response) => {
    const { roomId } = req.params;
    const anonymous = req.body?.anonymous === true;
    const actor = await withName(roomId, actorOf(req));
    reply(res, liveStore.ask(roomId, actor, req.body?.text, anonymous), question => ({ question }));
  });

  app.post(`${base}/questions/:id/upvote`, ...guards, (req: Request, res: Response) => {
    const id = idParam(req.params.id);
    if (!id || typeof req.body?.on !== 'boolean') return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    reply(res, liveStore.upvote(req.params.roomId, actorOf(req).userId, id, req.body.on), question => ({ question }));
  });

  app.post(`${base}/questions/:id/answered`, ...guards, (req: Request, res: Response) => {
    const id = idParam(req.params.id);
    if (!id || typeof req.body?.answered !== 'boolean') return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    reply(res, liveStore.markAnswered(req.params.roomId, actorOf(req), id, req.body.answered), question => ({ question }));
  });

  app.delete(`${base}/questions/:id`, ...guards, (req: Request, res: Response) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    reply(res, liveStore.deleteQuestion(req.params.roomId, actorOf(req), id), () => ({ ok: true }));
  });

  app.post(`${base}/ban`, ...guards, async (req: Request, res: Response) => {
    const { roomId } = req.params;
    const actor = actorOf(req);
    const target = idParam(req.body?.userId);
    if (!target || typeof req.body?.banned !== 'boolean') return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    if (!actor.isManager) return res.status(403).json({ error: 'FORBIDDEN', message: '只有主持可以禁言' });
    if (req.body.banned) {
      try {
        if (target === req.room?.hostUserId || (await roleOf(roomId, target)) === 'moderator') {
          return res.status(403).json({ error: 'FORBIDDEN', message: '不能禁言房主或同工' });
        }
      } catch (e) {
        console.error('[live] role lookup failed:', (e as Error).message);
        return res.status(502).json({ error: 'UPSTREAM', message: '暂时查不到成员信息，请稍后再试' });
      }
    }
    reply(res, liveStore.setBanned(roomId, actor, target, req.body.banned), () => ({ ok: true }));
  });

  if (!sweeper) {
    sweeper = setInterval(() => {
      void liveStore.sweepAll(async roomId => {
        try { return (await readPresence(roomId)).length; } catch { return null; }
      });
    }, SWEEP_MS);
    sweeper.unref();
  }
}
