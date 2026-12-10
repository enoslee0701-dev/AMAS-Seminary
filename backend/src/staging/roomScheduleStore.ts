/**
 * 语音房第 2 期 · 预约（`public.app_room_schedules`，Enos 2026-12-10 批准建表；SQL 草稿 0028 待 Enos 执行）。
 *
 * 一行 = 某房间的一场预约：什么时候开始、叫什么、什么主题、要不要在大厅显示。
 * 表还没建时 PostgREST 回 404，路由层用 isMissingTable 认出来，如实回「还没开通」。
 */
import crypto from 'node:crypto';
import { deleteRows, insertRow, selectRows, toEpochMs, fromEpochMs } from './pgData.js';

const SCHEDULES = 'app_room_schedules';
const eq = (v: string) => `eq.${encodeURIComponent(v)}`;

export interface ScheduleRecord {
  id: string;
  roomId: string;
  theme: string;
  title: string;
  startsAt: number;
  listed: boolean;
  createdAt: number;
}

interface ScheduleRow {
  id: string;
  room_id: string;
  theme: string;
  title: string;
  starts_at: string;
  listed: boolean;
  created_by: string;
  created_at: string;
}

const toRecord = (r: ScheduleRow): ScheduleRecord => ({
  id: r.id, roomId: r.room_id, theme: r.theme, title: r.title,
  startsAt: toEpochMs(r.starts_at), listed: Boolean(r.listed), createdAt: toEpochMs(r.created_at),
});

export async function createSchedule(input: {
  roomId: string; theme: string; title: string; startsAt: number; listed: boolean; createdBy: string; at?: number;
}): Promise<ScheduleRecord> {
  const row: ScheduleRow = {
    id: crypto.randomUUID(),
    room_id: input.roomId,
    theme: input.theme,
    title: input.title,
    starts_at: fromEpochMs(input.startsAt),
    listed: input.listed,
    created_by: input.createdBy,
    created_at: fromEpochMs(input.at ?? Date.now()),
  };
  await insertRow<ScheduleRow>(SCHEDULES, row as unknown as Record<string, unknown>);
  return toRecord(row);
}

/** 本房还没过去的预约（开始后 1 小时内仍算「正在进行 / 刚开始」），按时间排。 */
export async function listRoomSchedules(roomId: string, now = Date.now()): Promise<ScheduleRecord[]> {
  const from = fromEpochMs(now - 60 * 60 * 1000);
  const rows = await selectRows<ScheduleRow>(SCHEDULES,
    `select=*&room_id=${eq(roomId)}&starts_at=gte.${encodeURIComponent(from)}&order=starts_at.asc&limit=20`);
  return rows.map(toRecord);
}

/** 所有房间里愿意在大厅显示、接下来 14 天内的预约（再由路由按房间密码、主题筛）。 */
export async function listListedUpcoming(now = Date.now(), theme?: string): Promise<ScheduleRecord[]> {
  const from = fromEpochMs(now - 15 * 60 * 1000);
  const to = fromEpochMs(now + 14 * 24 * 60 * 60 * 1000);
  const rows = await selectRows<ScheduleRow>(SCHEDULES,
    `select=*&listed=eq.true&starts_at=gte.${encodeURIComponent(from)}&starts_at=lte.${encodeURIComponent(to)}`
    + `${theme ? `&theme=${eq(theme)}` : ''}&order=starts_at.asc&limit=50`);
  return rows.map(toRecord);
}

export async function deleteSchedule(roomId: string, id: string): Promise<void> {
  await deleteRows(SCHEDULES, `id=${eq(id)}&room_id=${eq(roomId)}`);
}
