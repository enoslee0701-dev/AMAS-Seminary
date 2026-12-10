/**
 * 语音房 2.0 第 2 期 · 举报与房间黑名单的 Postgres 数据层（设计文档 §6.9、附录 D）。
 *
 *   举报     `public.app_room_reports`   同一人在同一房间对同一人只记一次
 *   黑名单   `public.app_room_bans`      主键 (room_id, user_id)；until 为空 = 一直有效
 *
 * 身份一律是 Supabase UUID（与 app_room_members 同源），不接受客户端自称的身份。
 *
 * ── 表还没建的时候 ─────────────────────────────────────────────────
 * 建表 SQL 是草稿（docs/operations/patches/0028_voice_room_phase2.sql），要 Enos 在库里执行。
 * 执行之前 PostgREST 对这两张表回 404（PGRST205）。`isMissingTable` 认出这种情况：
 *   - 举报 / 拉黑接口如实回 503「还没开通」，不假装成功；
 *   - 进房检查黑名单时当作「没人被拉黑」——表都没有，不可能有黑名单。
 * 别的错误照常往上抛。
 */
import {
  StagingRequestError, deleteRows, insertRow, selectOne, selectRows, upsertRow, toEpochMs, fromEpochMs,
} from './pgData.js';

const REPORTS = 'app_room_reports';
const BANS = 'app_room_bans';

const eq = (v: string) => `eq.${encodeURIComponent(v)}`;

export type RoomReportKind = 'voice' | 'chat' | 'question' | 'other';
export const ROOM_REPORT_KINDS: RoomReportKind[] = ['voice', 'chat', 'question', 'other'];

export type RoomReportReason = 'harassment' | 'spam' | 'unsafe' | 'impersonation' | 'other';
export const ROOM_REPORT_REASONS: RoomReportReason[] = ['harassment', 'spam', 'unsafe', 'impersonation', 'other'];

/** 举报时可选的一句补充说明，上限与提问一致。 */
export const REPORT_DETAIL_MAX = 140;

/** 拉黑期限（天）；null = 一直有效，直到主持解除。 */
export const BAN_DAYS: (number | null)[] = [1, 7, 30, null];

export function isMissingTable(e: unknown): boolean {
  return e instanceof StagingRequestError
    && (e.status === 404 || /PGRST205|42P01/.test(e.detail));
}

// ──────────────────────────── 举报 ────────────────────────────

export interface RoomReportRecord {
  id: string;
  targetUserId: string;
  kind: RoomReportKind;
  reason: RoomReportReason;
  detail: string | null;
  status: string;
  createdAt: number;
}

interface ReportRow {
  id: string;
  room_id: string;
  target_user_id: string;
  reporter_user_id: string;
  kind: RoomReportKind;
  reason: RoomReportReason;
  detail: string | null;
  status: string;
  created_at: string;
}

/**
 * 举报。同一人在同一房间对同一人重复举报不产生新行（表上 unique (room_id, target_user_id, reporter_user_id)）。
 * 返回 false = 已经举报过。
 */
export async function createRoomReport(input: {
  id: string; roomId: string; targetUuid: string; reporterUuid: string;
  kind: RoomReportKind; reason: RoomReportReason; detail: string | null; at?: number;
}): Promise<boolean> {
  const existing = await selectOne<ReportRow>(REPORTS,
    `select=id&room_id=${eq(input.roomId)}&target_user_id=${eq(input.targetUuid)}&reporter_user_id=${eq(input.reporterUuid)}`);
  if (existing) return false;
  await insertRow<ReportRow>(REPORTS, {
    id: input.id,
    room_id: input.roomId,
    target_user_id: input.targetUuid,
    reporter_user_id: input.reporterUuid,
    kind: input.kind,
    reason: input.reason,
    detail: input.detail,
    status: 'open',
    created_at: fromEpochMs(input.at ?? Date.now()),
  });
  return true;
}

/** 本房举报，最新在前，最多 100 条。**不含举报人**：主持看得到被举报的是谁、为什么，看不到是谁举报的。 */
export async function listRoomReports(roomId: string): Promise<RoomReportRecord[]> {
  const rows = await selectRows<ReportRow>(REPORTS,
    `select=id,target_user_id,kind,reason,detail,status,created_at&room_id=${eq(roomId)}&order=created_at.desc&limit=100`);
  return rows.map(r => ({
    id: r.id, targetUserId: r.target_user_id, kind: r.kind, reason: r.reason,
    detail: r.detail ?? null, status: r.status, createdAt: toEpochMs(r.created_at),
  }));
}

// ──────────────────────────── 黑名单 ────────────────────────────

export interface RoomBanRecord {
  userId: string;
  /** null = 一直有效 */
  until: number | null;
  createdAt: number;
}

interface BanRow {
  room_id: string;
  user_id: string;
  banned_by: string;
  until: string | null;
  created_at: string;
}

const activeAt = (r: BanRow, now: number) => r.until === null || toEpochMs(r.until) > now;

export async function banFromRoom(input: {
  roomId: string; userUuid: string; bannedBy: string; until: number | null; at?: number;
}): Promise<void> {
  await upsertRow<BanRow>(BANS, {
    room_id: input.roomId,
    user_id: input.userUuid,
    banned_by: input.bannedBy,
    until: input.until === null ? null : fromEpochMs(input.until),
    created_at: fromEpochMs(input.at ?? Date.now()),
  });
}

export async function unbanFromRoom(roomId: string, userUuid: string): Promise<void> {
  await deleteRows(BANS, `room_id=${eq(roomId)}&user_id=${eq(userUuid)}`);
}

/** 此人现在是否在本房黑名单里（过期的不算）。表还没建 → 不在。 */
export async function activeBan(roomId: string, userUuid: string, now = Date.now()): Promise<RoomBanRecord | null> {
  let row: BanRow | undefined;
  try {
    row = await selectOne<BanRow>(BANS, `select=*&room_id=${eq(roomId)}&user_id=${eq(userUuid)}`);
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
  if (!row || !activeAt(row, now)) return null;
  return { userId: row.user_id, until: row.until === null ? null : toEpochMs(row.until), createdAt: toEpochMs(row.created_at) };
}

/** 本房仍有效的黑名单，最新在前。 */
export async function listRoomBans(roomId: string, now = Date.now()): Promise<RoomBanRecord[]> {
  const rows = await selectRows<BanRow>(BANS, `select=*&room_id=${eq(roomId)}&order=created_at.desc&limit=200`);
  return rows.filter(r => activeAt(r, now)).map(r => ({
    userId: r.user_id, until: r.until === null ? null : toEpochMs(r.until), createdAt: toEpochMs(r.created_at),
  }));
}
