/**
 * 语音房第 2 期 · 代祷「已蒙应允」与「已归档」（`public.app_prayer_share_states`；
 * Enos 2026-12-10 批准第 2 期建表，含「代祷已蒙应允」；SQL 草稿 0028 待 Enos 执行）。
 *
 * 不改原来的 app_prayer_shares：另建一张小表，一条代祷最多一行。没有行 = 代祷中。
 *   answered_at / answer_note  作者标「已蒙应允」，可附一句感恩的话（≤140 字）
 *   archived_at                作者或主持归档（墙上收起来，不删）
 *
 * 表还没建：读当作全部「代祷中」并告诉调用方 ready=false；写由路由回 503 NOT_READY。
 */
import { selectOne, selectRows, upsertRow, toEpochMs, fromEpochMs } from './pgData.js';
import { isMissingTable } from './roomSafetyStore.js';

const STATES = 'app_prayer_share_states';
const eq = (v: string) => `eq.${encodeURIComponent(v)}`;
const inList = (ids: string[]): string => `in.(${ids.map(i => `"${i}"`).join(',')})`;

export const ANSWER_NOTE_MAX = 140;

export interface ShareState {
  answeredAt: number | null;
  answerNote: string | null;
  archivedAt: number | null;
}

interface StateRow {
  share_id: string;
  room_id: string;
  answered_at: string | null;
  answer_note: string | null;
  archived_at: string | null;
  updated_by: string;
  updated_at: string;
}

const toState = (r: StateRow): ShareState => ({
  answeredAt: r.answered_at ? toEpochMs(r.answered_at) : null,
  answerNote: r.answer_note ?? null,
  archivedAt: r.archived_at ? toEpochMs(r.archived_at) : null,
});

/** 一批代祷的状态。ready=false：表还没建（全部按「代祷中」）。 */
export async function statesFor(shareIds: string[]): Promise<{ ready: boolean; states: Map<string, ShareState> }> {
  const states = new Map<string, ShareState>();
  // 空墙没有卡片，用不上按钮，不为它多查一次
  if (shareIds.length === 0) return { ready: true, states };
  try {
    const rows = await selectRows<StateRow>(STATES, `select=*&share_id=${inList(shareIds)}`);
    for (const r of rows) states.set(r.share_id, toState(r));
    return { ready: true, states };
  } catch (e) {
    if (isMissingTable(e)) return { ready: false, states };
    throw e;
  }
}

export async function stateOf(shareId: string): Promise<ShareState | null> {
  const r = await selectOne<StateRow>(STATES, `select=*&share_id=${eq(shareId)}`);
  return r ? toState(r) : null;
}

/** 改一条代祷的状态（读出原来的，合并后整行写回）。表没建时往外抛，由路由认出来回 NOT_READY。 */
export async function updateShareState(
  shareId: string, roomId: string, by: string,
  patch: Partial<ShareState>, at = Date.now(),
): Promise<ShareState> {
  const prev = (await stateOf(shareId)) ?? { answeredAt: null, answerNote: null, archivedAt: null };
  const next: ShareState = { ...prev, ...patch };
  await upsertRow<StateRow>(STATES, {
    share_id: shareId,
    room_id: roomId,
    answered_at: next.answeredAt == null ? null : fromEpochMs(next.answeredAt),
    answer_note: next.answerNote,
    archived_at: next.archivedAt == null ? null : fromEpochMs(next.archivedAt),
    updated_by: by,
    updated_at: fromEpochMs(at),
  });
  return next;
}
