import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { getDatabase } from '../db.mjs';

export const passwordHashCostFactor = 12;
export const sessionCookieName = 'amas_session_id';

function readSessionTtlMs() {
  const raw = process.env.AMAS_API_SESSION_TTL_MS;
  if (raw === undefined || raw === null || raw === '') {
    return 1000 * 60 * 60 * 12;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 1000 * 60 * 60 * 12;
}

export function buildSessionExpiryTimestamp(lastAuthenticatedAt) {
  const ttl = readSessionTtlMs();
  if (!Number.isFinite(ttl) || ttl < 0) return null;
  const authenticatedAt = Date.parse(lastAuthenticatedAt);
  if (!Number.isFinite(authenticatedAt)) return null;
  return new Date(authenticatedAt + ttl).toISOString();
}

function attachExpiry(session) {
  if (!session) return null;
  return {
    ...session,
    expiresAt: buildSessionExpiryTimestamp(session.lastAuthenticatedAt),
  };
}

function isSessionExpired(session) {
  const ttl = readSessionTtlMs();
  if (!Number.isFinite(ttl) || ttl < 0) return false;
  if (!session || typeof session.lastAuthenticatedAt !== 'string') return false;
  const authenticatedAt = Date.parse(session.lastAuthenticatedAt);
  if (!Number.isFinite(authenticatedAt)) return false;
  return Date.now() - authenticatedAt >= ttl;
}

export function buildSessionCookie(sessionId) {
  return `${sessionCookieName}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax`;
}

export function buildClearedSessionCookie() {
  return `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function parseCookies(headerValue = '') {
  return Object.fromEntries(
    headerValue
      .split(';')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((entry) => {
        const separatorIndex = entry.indexOf('=');
        if (separatorIndex === -1) return [entry, ''];
        return [entry.slice(0, separatorIndex), decodeURIComponent(entry.slice(separatorIndex + 1))];
      }),
  );
}

// ---------------------------------------------------------------------------
// User helpers
// ---------------------------------------------------------------------------

export function findUser(account) {
  if (typeof account !== 'string' || !account.trim()) return null;
  const db = getDatabase();
  const row = db
    .prepare('SELECT account, passwordHash, displayName, role, degree, createdAt FROM users WHERE account = ?')
    .get(account.trim());
  return row ?? null;
}

export function insertUser({ account, password, degree, displayName }) {
  const db = getDatabase();
  const normalizedAccount = account.trim();
  const passwordHash = bcrypt.hashSync(password, passwordHashCostFactor);
  const user = {
    account: normalizedAccount,
    passwordHash,
    displayName: (displayName && displayName.trim()) || normalizedAccount,
    role: 'student',
    degree,
    createdAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO users (account, passwordHash, displayName, role, degree, createdAt)
     VALUES (@account, @passwordHash, @displayName, @role, @degree, @createdAt)`,
  ).run(user);
  return user;
}

export function updateUserDisplayName(account, displayName) {
  if (!account || typeof displayName !== 'string') return;
  const db = getDatabase();
  db.prepare('UPDATE users SET displayName = ? WHERE account = ?').run(displayName, account);
}

export function updateUserDegree(account, degree) {
  if (!account || typeof degree !== 'string') return;
  const db = getDatabase();
  db.prepare('UPDATE users SET degree = ? WHERE account = ?').run(degree, account);
}

/**
 * Replace the bcrypt password hash for a user. Caller is responsible for
 * verifying the previous password (or otherwise authorizing the swap).
 */
export function updateUserPassword(account, newPassword) {
  if (!account || typeof newPassword !== 'string' || !newPassword) return;
  const db = getDatabase();
  const passwordHash = bcrypt.hashSync(newPassword, passwordHashCostFactor);
  db.prepare('UPDATE users SET passwordHash = ? WHERE account = ?').run(passwordHash, account);
}

/**
 * Cascade-delete an account: drops the user row, its sessions and snapshot.
 * Returns the number of user rows actually removed (0 means no-op).
 */
export function deleteAccountCascade(account) {
  if (!account) return 0;
  const db = getDatabase();
  // Wrap in a transaction so a partial deletion can't leave dangling rows.
  const tx = db.transaction((acc) => {
    db.prepare('DELETE FROM sessions WHERE account = ?').run(acc);
    db.prepare('DELETE FROM snapshots WHERE account = ?').run(acc);
    return db.prepare('DELETE FROM users WHERE account = ?').run(acc).changes;
  });
  return tx(account);
}

export async function verifyPassword(user, password) {
  if (!user || typeof user.passwordHash !== 'string' || !user.passwordHash) {
    return { matches: false };
  }
  const matches = await bcrypt.compare(password, user.passwordHash);
  return { matches };
}

// ---------------------------------------------------------------------------
// Session helpers
// ---------------------------------------------------------------------------

export function buildAuthSession({ account, degree, role = 'student' }) {
  const lastAuthenticatedAt = new Date().toISOString();
  return {
    account: typeof account === 'string' ? account.trim() : account,
    role,
    degree,
    lastAuthenticatedAt,
    expiresAt: buildSessionExpiryTimestamp(lastAuthenticatedAt),
  };
}

export function saveSessionRow(token, session) {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO sessions (token, account, lastAuthenticatedAt, expiresAt)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET
       account = excluded.account,
       lastAuthenticatedAt = excluded.lastAuthenticatedAt,
       expiresAt = excluded.expiresAt`,
  ).run(token, session.account, session.lastAuthenticatedAt, session.expiresAt ?? null);
}

export function deleteSessionRow(token) {
  if (!token) return;
  const db = getDatabase();
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function loadSessionRow(token) {
  if (!token) return null;
  const db = getDatabase();
  const row = db
    .prepare('SELECT token, account, lastAuthenticatedAt, expiresAt FROM sessions WHERE token = ?')
    .get(token);
  if (!row) return null;
  const user = findUser(row.account);
  return {
    token: row.token,
    account: row.account,
    role: user?.role ?? 'student',
    degree: user?.degree ?? '',
    lastAuthenticatedAt: row.lastAuthenticatedAt,
    expiresAt: row.expiresAt ?? null,
  };
}

/**
 * Derive the session context for an incoming request. Expired sessions are
 * evicted from the DB and flagged for cookie clearing. A dangling cookie
 * (token without a matching row) is also cleared.
 */
export function getRequestSessionContext(c) {
  const cookies = parseCookies(c.req.header('cookie') ?? '');
  const sessionId = cookies[sessionCookieName] ?? null;
  let session = sessionId ? loadSessionRow(sessionId) : null;
  let shouldClearCookie = Boolean(sessionId) && !session;

  if (sessionId && session && isSessionExpired(session)) {
    deleteSessionRow(sessionId);
    session = null;
    shouldClearCookie = true;
  }

  return {
    sessionId,
    session: session ? attachExpiry(session) : null,
    shouldClearCookie,
  };
}

export function applyClearedCookieIfNeeded(c, sessionContext) {
  if (sessionContext?.shouldClearCookie) {
    c.header('Set-Cookie', buildClearedSessionCookie());
  }
}

export function setSessionCookie(c, sessionId) {
  c.header('Set-Cookie', buildSessionCookie(sessionId));
}

export function clearSessionCookie(c) {
  c.header('Set-Cookie', buildClearedSessionCookie());
}

export function refreshAuthSession(session) {
  const lastAuthenticatedAt = new Date().toISOString();
  return {
    ...session,
    lastAuthenticatedAt,
    expiresAt: buildSessionExpiryTimestamp(lastAuthenticatedAt),
  };
}

export function newSessionToken() {
  return randomUUID();
}
