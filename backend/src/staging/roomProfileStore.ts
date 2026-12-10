/**
 * 语音房第 2 期 · 房间资料持久化（`public.app_room_profiles`，Enos 2026-12-10 批准建表；SQL 草稿 0028 待 Enos 执行）。
 *
 * 大厅「正在进行」只在服务器内存里（本场有效）；这里把主持最近一次报的资料存下来，
 * 让成员从分享卡片、预约进房时也看到主持现在的标题和公告，服务器重启也不丢。
 *
 * 表还没建：读当作「没存过」，写当作「没存上」——都不影响房间照常用（与黑名单同一做法）。
 */
import { selectOne, upsertRow, toEpochMs, fromEpochMs } from './pgData.js';
import { isMissingTable } from './roomSafetyStore.js';
import type { ProfileInput } from '../directory/store.js';

const PROFILES = 'app_room_profiles';
const eq = (v: string) => `eq.${encodeURIComponent(v)}`;

interface ProfileRow {
  room_id: string;
  theme: string;
  format: string | null;
  title: string;
  announcement: string | null;
  listed: boolean;
  safety_mode: boolean;
  updated_by: string;
  updated_at: string;
}

export interface SavedProfile extends ProfileInput {
  updatedAt: number;
}

/** 存上了 → true；表还没建 → false；别的错往外抛（由调用方决定是否影响请求）。 */
export async function saveRoomProfile(roomId: string, p: ProfileInput, by: string, at = Date.now()): Promise<boolean> {
  const row: ProfileRow = {
    room_id: roomId,
    theme: p.theme,
    format: p.format,
    title: p.title,
    announcement: p.notice,
    listed: p.listed,
    safety_mode: p.theme === 'mission',
    updated_by: by,
    updated_at: fromEpochMs(at),
  };
  try {
    await upsertRow<ProfileRow>(PROFILES, row as unknown as Record<string, unknown>);
    return true;
  } catch (e) {
    if (isMissingTable(e)) return false;
    throw e;
  }
}

/** 没存过 / 表还没建 → null。 */
export async function loadRoomProfile(roomId: string): Promise<SavedProfile | null> {
  try {
    const r = await selectOne<ProfileRow>(PROFILES, `select=*&room_id=${eq(roomId)}`);
    if (!r) return null;
    return {
      theme: r.theme as ProfileInput['theme'],
      format: r.format ?? null,
      title: r.title,
      notice: r.announcement ?? null,
      listed: Boolean(r.listed),
      updatedAt: toEpochMs(r.updated_at),
    };
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}
