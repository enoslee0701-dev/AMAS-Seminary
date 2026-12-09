import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { activeUserUuid, isMember, requireRoomExists, requireRoomManager, requireRoomMember } from '../middleware/roomAuth.js';
import { roomProfileLimiter } from '../middleware/rateLimit.js';
import { stagingConfigured } from '../staging/pgData.js';
import { getRoom } from '../staging/roomStore.js';
import { readPresence, onlineCount } from '../rooms/presence.js';
import { stageStore } from '../stage/store.js';
import {
  DIRECTORY_LIMITS, DIRECTORY_THEMES, UNLISTED_THEMES, liveDirectory, listingVisible, parseProfile,
  type DirectoryTheme, type LiveProfile,
} from '../directory/store.js';

/**
 * 语音房 2.0 · 大厅「正在进行」（V-12）。设计文档 §6.1、§7.5。
 *
 *   GET    /api/rooms/live?theme=              登录即可；只返回此人此刻能看到的、有人在线的房间
 *   PUT    /api/rooms/:roomId/live/profile     主持：本场资料 { theme, format?, title, notice?, listed }
 *   DELETE /api/rooms/:roomId/live/profile     主持：从大厅撤下
 *
 * 只在内存（directory/store.ts）。在线人数取 presence，台上人数取 Stage，主持名取 presence 里服务器给的名字
 * （SEC-2：显示名只从服务器读）。拿不到的就不返回，不写假数字。
 */

export interface LiveListing {
  roomId: string;
  theme: DirectoryTheme;
  format: string | null;
  title: string;
  notice: string | null;
  hostName: string | null;
  online: number;
  onStage: number;
  locked: boolean;
  isMember: boolean;
  startedAt: number;
}

const SWEEP_MS = 30_000;
let sweeper: NodeJS.Timeout | null = null;

async function toListing(p: LiveProfile, uid: string): Promise<LiveListing | null> {
  if (UNLISTED_THEMES.has(p.theme)) return null;
  try {
    const rec = await getRoom(p.roomId);
    if (!rec) { liveDirectory.remove(p.roomId); return null; }
    const presence = await readPresence(p.roomId);
    if (presence.length === 0) return null;
    const hasPassword = Boolean(rec.passwordHash);
    const member = rec.hostUserId === uid || await isMember(p.roomId, uid);
    if (!listingVisible(p, { online: presence.length, hasPassword, isMember: member })) return null;
    const host = rec.hostUserId ? presence.find(x => x.userId === rec.hostUserId) : undefined;
    return {
      roomId: p.roomId, theme: p.theme, format: p.format, title: p.title, notice: p.notice,
      hostName: host?.name ?? null,
      online: presence.length,
      onStage: stageStore.peek(p.roomId)?.seats.filter(s => s.userId).length ?? 0,
      locked: hasPassword,
      isMember: member,
      startedAt: p.startedAt,
    };
  } catch (e) {
    // 一间查不到不影响别的房间；查不到的这间不列（不猜）
    console.error('[directory] listing lookup failed:', (e as Error).message);
    return null;
  }
}

export function registerDirectoryRoutes(app: Express): void {
  app.get('/api/rooms/live', requireAuth, async (req: Request, res: Response) => {
    const uid = activeUserUuid(req);
    if (!uid) return res.status(401).json({ error: 'User token required.' });
    if (!stagingConfigured()) return res.status(503).json({ error: 'Staging database not configured.' });
    const theme = req.query.theme;
    if (theme !== undefined && !DIRECTORY_THEMES.includes(theme as DirectoryTheme)) {
      return res.status(400).json({ error: 'BAD_REQUEST', message: '主题不合法' });
    }
    const candidates = liveDirectory.all().filter(p => !theme || p.theme === theme);
    const rooms = (await Promise.all(candidates.map(p => toListing(p, uid))))
      .filter((x): x is LiveListing => x !== null)
      .sort((a, b) => b.online - a.online || a.startedAt - b.startedAt)
      .slice(0, DIRECTORY_LIMITS.listMax);
    res.json({ rooms, serverTime: Date.now() });
  });

  const managerGuards = [requireAuth, requireRoomExists, requireRoomMember, requireRoomManager] as const;

  app.put('/api/rooms/:roomId/live/profile', ...managerGuards, roomProfileLimiter, (req: Request, res: Response) => {
    const parsed = parseProfile(req.body);
    if (!parsed.ok) return res.status(400).json({ error: 'BAD_REQUEST', message: parsed.message });
    const saved = liveDirectory.put(req.params.roomId, parsed.value);
    if (!saved) return res.status(503).json({ error: 'DIRECTORY_FULL', message: '大厅暂时登记不下更多房间，房间照常可用' });
    res.json({ profile: saved });
  });

  app.delete('/api/rooms/:roomId/live/profile', ...managerGuards, (req: Request, res: Response) => {
    liveDirectory.remove(req.params.roomId);
    res.json({ ok: true });
  });

  if (!sweeper) {
    sweeper = setInterval(() => {
      void liveDirectory.sweepAll(async roomId => {
        try { return await onlineCount(roomId); } catch { return null; }
      });
    }, SWEEP_MS);
    sweeper.unref();
  }
}
