// ptSyncService — cross-device backup for Pocket Theology state.
//
// localStorage stays the source of truth for instant boot; the backend row
// (PUT /api/pt/state) is a per-user backup that lets XP / streak / progress
// follow the user across devices. All calls are best-effort: without a
// backend or a signed-in user everything silently no-ops and the feature
// degrades to local-only (previous behavior).

import type { PTUserState, PTJournalEntry } from '../components/PocketTheology/types';
import { fetchAuthed, getAccessToken, getCurrentUser } from './authService';

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

/** True when both a backend and a signed-in user session are present. */
export function isPtSyncAvailable(): boolean {
  return apiBase().length > 0 && Boolean(getAccessToken());
}

/**
 * 现在这份同步算在谁头上。没有身份返回 null。
 *
 * 服务端那一行是**按人存的**，所以「是谁的」必须能说得出来：
 * 上报时要绑发起者，取回后合并前也要再核一次。
 */
export function ptSyncIdentity(): string | null {
  const id = getCurrentUser()?.id;
  return typeof id === 'string' && id ? id : null;
}

/** GET the server copy. null → no backend / not signed in / no row / error. */
export async function fetchServerPtState(): Promise<PTUserState | null> {
  if (!isPtSyncAvailable()) return null;
  try {
    const res = await fetchAuthed(`${apiBase()}/api/pt/state`);
    if (!res.ok) return null;
    const body = (await res.json()) as { state?: PTUserState | null };
    return body.state ?? null;
  } catch {
    return null;
  }
}

/**
 * Merge a local and a server PTUserState without losing progress from
 * either device. Field-wise union — "most progress wins":
 * - xp: max
 * - streak: the side with the later lastDate (ties → larger current);
 *   longest is always the overall max
 * - progress / badges / favorites: union (per-lesson: earliest completion
 *   kept, best score kept)
 * - journal: 只留在本机。以前已经传上去的取回来一次（`notesImported`），之后不再看服务器那份，
 *   否则本机删掉的反思会从服务器回来
 * - scalar preferences (onboarded, dailyGoalMinutes, ...): local wins,
 *   server fills gaps
 */
export function mergePtState(local: PTUserState, server: PTUserState): PTUserState {
  const streak = (server.streak?.lastDate ?? '') > (local.streak?.lastDate ?? '')
    ? server.streak
    : (server.streak?.lastDate ?? '') === (local.streak?.lastDate ?? '') &&
        (server.streak?.current ?? 0) > (local.streak?.current ?? 0)
      ? server.streak
      : local.streak;

  const progress: PTUserState['progress'] = { ...server.progress };
  for (const [lessonId, entry] of Object.entries(local.progress ?? {})) {
    const other = progress[lessonId];
    if (!other) { progress[lessonId] = entry; continue; }
    progress[lessonId] = {
      status: 'completed',
      ...(entry.score === undefined && other.score === undefined ? {} : { score: Math.max(entry.score ?? 0, other.score ?? 0) }),
      completedAt: entry.completedAt < other.completedAt ? entry.completedAt : other.completedAt,
    };
  }

  const oldNotes = local.notesImported ? [] : server.journal ?? [];
  const journalById = new Map<string, PTJournalEntry>();
  for (const e of [...oldNotes, ...(local.journal ?? [])]) journalById.set(e.id, e);
  const journal = [...journalById.values()].sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));

  return {
    ...server,
    ...local, // local scalar prefs win; explicit fields below override
    xp: Math.max(local.xp ?? 0, server.xp ?? 0),
    streak: {
      ...streak,
      longest: Math.max(local.streak?.longest ?? 0, server.streak?.longest ?? 0),
    },
    progress,
    badges: [...new Set([...(server.badges ?? []), ...(local.badges ?? [])])],
    favorites: [...new Set([...(server.favorites ?? []), ...(local.favorites ?? [])])],
    journal,
    lastGospelExpression: local.lastGospelExpression ?? (local.notesImported ? undefined : server.lastGospelExpression),
    notesImported: true,
  };
}

/** 能离开这台设备的部分。反思日志和福音练习的原文不在其中。 */
export function syncablePtState(state: PTUserState): Partial<PTUserState> {
  const { journal: _journal, lastGospelExpression: _gospel, notesImported: _imported, ...rest } = state;
  return rest;
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingState: PTUserState | null = null;
let pendingOwner: string | null = null;

async function flushPush(): Promise<void> {
  const state = pendingState;
  const owner = pendingOwner;
  pendingState = null;
  pendingOwner = null;
  if (!state || !isPtSyncAvailable()) return;
  // 换人了（或登出了）：这份不是他的，宁可丢一次上报也不能写进别人那一行
  if (!owner || ptSyncIdentity() !== owner) return;
  try {
    await fetchAuthed(`${apiBase()}/api/pt/state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: syncablePtState(state) }),
    });
  } catch {
    // Best-effort: next state change retries; localStorage still has it.
  }
}

/**
 * Debounced fire-and-forget upload. Rapid state changes (finishing a
 * lesson touches xp + streak + progress + badges) collapse into one PUT.
 */
export function schedulePtStatePush(state: PTUserState, debounceMs = 2000): void {
  if (!isPtSyncAvailable()) return;
  pendingState = state;
  /* 发起时把身份记下来。这一档是 2000ms 防抖，**这点时间足够换一个人登录** ——
     定时器触发时若不核对，就会拿乙的令牌把甲的 XP / 连续天数 / 灵修札记
     PUT 进乙那一行，而那一行是跨设备的，后果会跟着乙到别的设备上。
     growthSyncService 早就是这么做的，只有这里漏了。 */
  pendingOwner = ptSyncIdentity();
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushTimer = null; void flushPush(); }, debounceMs);
}
