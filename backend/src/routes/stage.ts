import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  activeUserUuid, requireRoomExists, requireRoomMember, isMember, roleOf, removeMember,
} from '../middleware/roomAuth.js';
import { clearPresence, readPresence } from '../rooms/presence.js';
import {
  activeInvite, canPublish, seatOf, MIC_MODES, STAGE_COMMAND_TYPES,
  type MicMode, type StageCommand, type StageErrorCode, type StageState,
} from '../stage/engine.js';
import { stageStore } from '../stage/store.js';
import { createLiveKitEffectSink, liveKitRoomApiFromConfig } from '../stage/livekitSync.js';
import { aliasStore } from '../rooms/aliases.js';
import { liveDirectory } from '../directory/store.js';
import { selfRecordingEnabled } from '../stage/recordingFlag.js';

/** 房主声明了安全模式，或本场登记的主题是宣教分享 → 不许录音。 */
function recordingBlocked(roomId: string): boolean {
  return aliasStore.isSafety(roomId) || liveDirectory.get(roomId)?.theme === 'mission';
}

/**
 * 语音房 2.0 · Stage 接口（V-03）。设计文档 §7.7。
 *
 *   GET  /api/rooms/:roomId/stage            完整台上状态 + 「我」的视角
 *   POST /api/rooms/:roomId/stage/commands   { type, ...参数, expectedRevision? }
 *
 * 守卫：登录 → 房间存在 → 是成员。主持类命令由引擎按 `isManager` 判定
 * （= 真人房主或本房同工，与 requireRoomManager 同一口径）。
 *
 * 身份一律是 Supabase UUID（activeUserUuid），与成员表、在线表同源；
 * 引擎里只存 userId，显示名由客户端从在线列表取——这里不返回姓名、email。
 */

const STATUS: Record<StageErrorCode, number> = {
  FORBIDDEN: 403, REMOVED: 403, CONFLICT: 409, SEAT_TAKEN: 409, SEAT_LOCKED: 409,
  STAGE_FULL: 409, HANDS_CLOSED: 409, RECORDING_BUSY: 409, NOT_FOUND: 404, BAD_REQUEST: 400,
};

const SWEEP_MS = 5_000;
const MAX_ID = 64;

/** 给客户端的视图。排队顺序全房可见（公开透明）；邀请只有主持看得到全部。 */
export function stageView(s: StageState, me: string, isManager: boolean, now: number) {
  const mySeat = seatOf(s, me);
  const qi = s.queue.findIndex(q => q.userId === me);
  const inv = activeInvite(s, me, now);
  return {
    stage: {
      roomId: s.roomId,
      revision: s.revision,
      config: s.config,
      seats: s.seats.map(x => ({ index: x.index, userId: x.userId, locked: x.locked, muted: x.muted })),
      queue: s.queue.map(q => q.userId),
      invites: isManager
        ? s.invites.filter(i => i.expiresAt > now).map(i => ({ userId: i.userId, seat: i.seat, expiresAt: i.expiresAt }))
        : [],
      timer: s.timer,
      recording: s.recording ?? null,
      recordingAllowed: Boolean(s.recordingAllowed),
      /** 这台服务器开通了讲员自录没有（默认没有）；没开通时前端不出现入口与开关。 */
      recordingEnabled: selfRecordingEnabled(),
      serverNow: now,
    },
    me: {
      userId: me,
      isManager,
      seat: mySeat?.index ?? null,
      muted: mySeat ? mySeat.muted : true,
      queuePosition: qi >= 0 ? qi + 1 : null,
      invite: inv ? { seat: inv.seat, expiresAt: inv.expiresAt } : null,
      canPublish: canPublish(s, me),
      removed: s.removed.includes(me),
    },
  };
}

const str = (v: unknown): string | undefined =>
  (typeof v === 'string' && v.length > 0 && v.length <= MAX_ID ? v : undefined);
const int = (v: unknown): number | undefined => (Number.isInteger(v) ? (v as number) : undefined);

/** 只挑认识的字段、做类型检查；任何不对的都返回 null（400）。 */
export function parseCommand(body: unknown): StageCommand | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const type = b.type as StageCommand['type'];
  if (!STAGE_COMMAND_TYPES.includes(type)) return null;
  switch (type) {
    case 'raise_hand': case 'lower_hand': case 'leave_seat': case 'accept_invite':
    case 'decline_invite': case 'next_speaker': case 'mute_all': case 'stop_timer':
    case 'start_recording': case 'stop_recording':
      return { type } as StageCommand;
    case 'take_seat': case 'lock_seat': case 'unlock_seat': {
      const seat = int(b.seat);
      return seat === undefined ? null : { type, seat };
    }
    case 'invite': {
      const userId = str(b.userId);
      const seat = b.seat === undefined || b.seat === null ? null : int(b.seat);
      return userId && seat !== undefined ? { type, userId, seat } : null;
    }
    case 'cancel_invite': case 'approve': case 'deny': case 'remove_from_stage': case 'remove_from_room': {
      const userId = str(b.userId);
      return userId ? { type, userId } : null;
    }
    case 'set_muted': {
      if (typeof b.muted !== 'boolean') return null;
      const userId = b.userId === undefined ? undefined : str(b.userId);
      if (b.userId !== undefined && !userId) return null;
      return { type, muted: b.muted, ...(userId ? { userId } : {}) };
    }
    case 'set_config': {
      const out: StageCommand & { type: 'set_config' } = { type };
      if (b.micMode !== undefined) {
        if (!MIC_MODES.includes(b.micMode as MicMode)) return null;
        out.micMode = b.micMode as MicMode;
      }
      if (b.seatCount !== undefined) {
        const n = int(b.seatCount);
        if (n === undefined) return null;
        out.seatCount = n;
      }
      if (b.speakSeconds !== undefined) {
        if (b.speakSeconds === null) out.speakSeconds = null;
        else {
          const n = int(b.speakSeconds);
          if (n === undefined) return null;
          out.speakSeconds = n;
        }
      }
      return out;
    }
    case 'allow_recording':
      return typeof b.on === 'boolean' ? { type, on: b.on } : null;
    case 'start_timer': {
      const seconds = int(b.seconds);
      const userId = b.userId === undefined || b.userId === null ? null : str(b.userId);
      if (typeof b.label !== 'string' || seconds === undefined || userId === undefined) return null;
      return { type, label: b.label, seconds, userId };
    }
    default:
      return null;
  }
}

async function onlineSet(roomId: string): Promise<ReadonlySet<string> | null> {
  try {
    return new Set((await readPresence(roomId)).map(p => p.userId));
  } catch {
    return null;
  }
}

let sweeper: NodeJS.Timeout | null = null;

export function registerStageRoutes(app: Express): void {
  const guards = [requireAuth, requireRoomExists, requireRoomMember] as const;

  app.get('/api/rooms/:roomId/stage', ...guards, (req: Request, res: Response) => {
    const uid = activeUserUuid(req)!;
    const s = stageStore.get(req.params.roomId);
    res.json(stageView(s, uid, Boolean(req.room?.isManager), Date.now()));
  });

  app.post('/api/rooms/:roomId/stage/commands', ...guards, async (req: Request, res: Response) => {
    const uid = activeUserUuid(req)!;
    const { roomId } = req.params;
    const isManager = Boolean(req.room?.isManager);
    const cmd = parseCommand(req.body);
    if (!cmd) return res.status(400).json({ error: 'BAD_REQUEST', message: '请求不合法' });
    const raw = (req.body ?? {}) as { expectedRevision?: unknown };
    const expectedRevision = Number.isInteger(raw.expectedRevision) ? raw.expectedRevision as number : undefined;

    // 指向别人的主持命令：对象必须是本房成员（防止把任意 id 塞进台上状态）
    const target = 'userId' in cmd ? cmd.userId : undefined;
    if (isManager && target && target !== uid && ['invite', 'remove_from_room'].includes(cmd.type)) {
      try {
        const host = req.room?.hostUserId;
        if (cmd.type === 'remove_from_room'
          && (target === host || (await roleOf(roomId, target)) === 'moderator')) {
          return res.status(403).json({ error: 'FORBIDDEN', message: '不能移出房主或同工' });
        }
        if (target !== host && !(await isMember(roomId, target))) {
          return res.status(404).json({ error: 'NOT_FOUND', message: '此人不是本房成员' });
        }
      } catch (e) {
        console.error('[stage] target lookup failed:', (e as Error).message);
        return res.status(502).json({ error: 'UPSTREAM', message: '暂时查不到成员信息，请稍后再试' });
      }
    }

    // 讲员自录默认关闭（等 Enos 决定）
    if ((cmd.type === 'start_recording' || cmd.type === 'allow_recording') && !selfRecordingEnabled()) {
      return res.status(403).json({ error: 'RECORDING_OFF', message: '讲员自录还没有开通' });
    }
    // 讲员自录：安全模式的房间（宣教分享）一律不许录（§5.9「讲员自录也关闭」）
    if (cmd.type === 'start_recording' && recordingBlocked(roomId)) {
      return res.status(403).json({ error: 'RECORDING_OFF', message: '这个房间开着安全模式，不能录音' });
    }

    const r = stageStore.apply(roomId, { userId: uid, isManager }, cmd, { expectedRevision });
    if (!r.ok) return res.status(STATUS[r.code]).json({ error: r.code, message: r.message });

    if (cmd.type === 'remove_from_room' && r.changed) {
      // 移出本场 = 解除成员关系 + 清在线；语音断开由副作用（disconnect）负责。
      // 失败只记录：本场的「已移出」在内存里已生效，引擎会拒绝此人的任何命令，进房也会被拦。
      try {
        await removeMember(roomId, cmd.userId);
        await clearPresence(roomId, cmd.userId);
      } catch (e) {
        console.error('[stage] remove member failed:', (e as Error).message);
      }
    }
    res.json(stageView(r.state, uid, isManager, Date.now()));
  });

  // 上下麦 / 闭麦 / 移出 → 同步到 LiveKit（未配置时为空操作）
  stageStore.setEffectSink(createLiveKitEffectSink(liveKitRoomApiFromConfig()));

  if (!sweeper) {
    sweeper = setInterval(() => { void stageStore.sweepAll(onlineSet); }, SWEEP_MS);
    sweeper.unref();
  }
}

/** 本场被移出的人不能重新 join（rooms.ts 的 join 用）。 */
export function removedFromSession(roomId: string, userId: string): boolean {
  return Boolean(stageStore.peek(roomId)?.removed.includes(userId));
}
