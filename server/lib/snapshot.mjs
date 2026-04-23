import { getDatabase } from '../db.mjs';

export const anonymousAccount = '__anonymous__';

function isRecord(value) {
  return typeof value === 'object' && value !== null;
}

export function createDefaultSnapshot() {
  return {
    version: 1,
    authSession: null,
    profile: {
      name: 'AMAS 学员',
      role: '亚洲宣教神学院 学员',
      bio: '愿主带领每一次学习与差传回应。',
      email: '',
      location: 'Bangkok',
    },
    courseRuntime: {},
    libraryRuntime: {},
    posts: [],
    conversations: [],
    notifications: [],
    chatMessages: {},
    voiceRooms: [],
  };
}

/**
 * Normalize a snapshot into the canonical shape, dropping any authSession and
 * merging in optional profile overrides (used to reflect the linked user row).
 *
 * @param {unknown} snapshot
 * @param {{ profile?: Partial<ReturnType<typeof createDefaultSnapshot>['profile']> }} overrides
 */
export function normalizeSnapshot(snapshot, overrides = {}) {
  const fallback = createDefaultSnapshot();
  const snap = isRecord(snapshot) ? snapshot : {};

  return {
    ...fallback,
    ...snap,
    version: 1,
    authSession: null,
    profile: {
      ...fallback.profile,
      ...(isRecord(snap.profile) ? snap.profile : {}),
      ...(isRecord(overrides.profile) ? overrides.profile : {}),
    },
    courseRuntime: isRecord(snap.courseRuntime) ? snap.courseRuntime : fallback.courseRuntime,
    libraryRuntime: isRecord(snap.libraryRuntime) ? snap.libraryRuntime : fallback.libraryRuntime,
    posts: Array.isArray(snap.posts) ? snap.posts : fallback.posts,
    conversations: Array.isArray(snap.conversations) ? snap.conversations : fallback.conversations,
    notifications: Array.isArray(snap.notifications) ? snap.notifications : fallback.notifications,
    chatMessages: isRecord(snap.chatMessages) ? snap.chatMessages : fallback.chatMessages,
    voiceRooms: Array.isArray(snap.voiceRooms) ? snap.voiceRooms : fallback.voiceRooms,
  };
}

export function createDefaultUserSnapshot(user) {
  const fallback = createDefaultSnapshot();
  if (!user) return fallback;

  return normalizeSnapshot(fallback, {
    profile: {
      name: user.displayName,
      role: `${user.degree} 学员`,
      email: user.account,
    },
  });
}

/**
 * Load (or synthesize) the snapshot row for an account. Passing a `null`
 * account yields the fresh default snapshot.
 */
export function loadSnapshot(account, user = null) {
  const targetAccount = account ?? null;
  if (!targetAccount) {
    return normalizeSnapshot(createDefaultSnapshot());
  }

  const db = getDatabase();
  const row = db.prepare('SELECT snapshotJson FROM snapshots WHERE account = ?').get(targetAccount);
  const stored = row ? safeParse(row.snapshotJson) : null;
  const base = stored ?? createDefaultUserSnapshot(user);

  return normalizeSnapshot(base, {
    profile: user
      ? {
          name: user.displayName,
          role: `${user.degree} 学员`,
          email: user.account,
        }
      : undefined,
  });
}

export function saveSnapshot(account, snapshot, user = null) {
  const targetAccount = account ?? anonymousAccount;
  const normalized = normalizeSnapshot(snapshot, {
    profile: user
      ? {
          name: user.displayName,
          role: `${user.degree} 学员`,
          email: user.account,
        }
      : undefined,
  });

  const db = getDatabase();
  const updatedAt = new Date().toISOString();
  db.prepare(
    `
    INSERT INTO snapshots (account, snapshotJson, updatedAt)
    VALUES (?, ?, ?)
    ON CONFLICT(account) DO UPDATE SET snapshotJson = excluded.snapshotJson, updatedAt = excluded.updatedAt
    `,
  ).run(targetAccount, JSON.stringify(normalized), updatedAt);

  return normalized;
}

/**
 * Compose the wire shape that GET /sync/snapshot returns — a canonical
 * snapshot with the current auth session re-attached.
 */
export function buildResponseSnapshot(account, user = null, session = null) {
  const snapshot = loadSnapshot(account, user);
  return {
    ...snapshot,
    authSession: session ?? null,
  };
}

function safeParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
