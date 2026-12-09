import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { activeUserUuid, isMember, requireRoomExists, requireRoomMember } from '../middleware/roomAuth.js';
import { readPresence } from '../rooms/presence.js';
import { boardStore, parseBoard, type BoardCommand, type BoardErrorCode } from '../board/store.js';

/**
 * 语音房 2.0 · 房间看板接口（V-09）。设计文档 §5.2、§5.3。
 *
 *   GET  /api/rooms/:roomId/board            { roomId, revision, board }
 *   POST /api/rooms/:roomId/board/commands   { type: set|goto|next|prev|done|clear|setlist_*|plan_*,
 *                                             board?, index?, songs?, items?, expectedRevision? }
 *
 * 守卫：登录 → 房间存在 → 是成员。放看板 / 翻页只有主持；轮流读经正在读的人可以点「读完了」。
 * 只在内存（board/store.ts），不写数据库。变化经房间事件流发 `board` 通知（只带 revision）。
 */

const STATUS: Record<BoardErrorCode, number> = { FORBIDDEN: 403, BAD_REQUEST: 400, NOT_FOUND: 404, CONFLICT: 409 };
const TYPES = ['set', 'goto', 'next', 'prev', 'done', 'clear', 'setlist_set', 'setlist_goto', 'setlist_clear', 'plan_set', 'plan_goto', 'plan_clear'] as const;
const SWEEP_MS = 30_000;
let sweeper: NodeJS.Timeout | null = null;

function parseCommand(body: unknown): BoardCommand | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!TYPES.includes(b.type as typeof TYPES[number])) return null;
  if (b.type === 'set') return { type: 'set', board: b.board };
  if (b.type === 'goto') return Number.isInteger(b.index) ? { type: 'goto', index: b.index as number } : null;
  if (b.type === 'setlist_set') return { type: 'setlist_set', songs: b.songs };
  if (b.type === 'setlist_goto') return Number.isInteger(b.index) ? { type: 'setlist_goto', index: b.index as number } : null;
  if (b.type === 'plan_set') return { type: 'plan_set', items: b.items };
  if (b.type === 'plan_goto') return Number.isInteger(b.index) ? { type: 'plan_goto', index: b.index as number } : null;
  return { type: b.type } as BoardCommand;
}

export function registerBoardRoutes(app: Express): void {
  const guards = [requireAuth, requireRoomExists, requireRoomMember] as const;

  app.get('/api/rooms/:roomId/board', ...guards, (req: Request, res: Response) => {
    res.json(boardStore.get(req.params.roomId));
  });

  app.post('/api/rooms/:roomId/board/commands', ...guards, async (req: Request, res: Response) => {
    const { roomId } = req.params;
    const cmd = parseCommand(req.body);
    if (!cmd) return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    const raw = (req.body ?? {}) as { expectedRevision?: unknown };
    const expectedRevision = Number.isInteger(raw.expectedRevision) ? raw.expectedRevision as number : undefined;
    const actor = { userId: activeUserUuid(req)!, isManager: Boolean(req.room?.isManager) };

    // 轮流读经 / 背经接龙的人必须是本房成员（防止把任意 id 塞进看板）
    if (cmd.type === 'set' && actor.isManager) {
      const parsed = parseBoard(cmd.board);
      if (parsed?.kind === 'rotation' || parsed?.kind === 'memory') {
        try {
          for (const id of parsed.readers) {
            if (id !== req.room?.hostUserId && !(await isMember(roomId, id))) {
              return res.status(404).json({ error: 'NOT_FOUND', message: parsed.kind === 'memory' ? '背经的人里有人不是本房成员' : '读经的人里有人不是本房成员' });
            }
          }
        } catch (e) {
          console.error('[board] member lookup failed:', (e as Error).message);
          return res.status(502).json({ error: 'UPSTREAM', message: '暂时查不到成员信息，请稍后再试' });
        }
      }
    }

    const r = boardStore.apply(roomId, actor, cmd, { expectedRevision });
    if (!r.ok) return res.status(STATUS[r.code]).json({ error: r.code, message: r.message });
    res.json(r.state);
  });

  if (!sweeper) {
    sweeper = setInterval(() => {
      void boardStore.sweepAll(async roomId => {
        try { return (await readPresence(roomId)).length; } catch { return null; }
      });
    }, SWEEP_MS);
    sweeper.unref();
  }
}
