// Prayer board route. The first cross-user feature in the app: anyone with a
// session can post a request, everyone (auth or anon) can read the board, and
// signed-in users can mark "我已为此代祷" once per request. Authors can flip
// status to "answered" or hard-delete their request (which cascades the
// intercession rows via FK).
//
// Anonymity policy:
//   - When a request is created with anonymous=true, the persisted authorName
//     is captured so the author still sees their own real name on their cards
//     (so they can keep track), but every OTHER viewer sees the literal
//     "匿名同工". The authorAccount field is omitted from responses unless the
//     viewer is the author.
import { zValidator } from '@hono/zod-validator';
import { randomUUID } from 'node:crypto';
import { getDatabase } from '../db.mjs';
import {
  applyClearedCookieIfNeeded,
  findUser,
  getRequestSessionContext,
} from '../lib/auth.mjs';
import { prayerRequestCreateSchema } from '../schemas.mjs';

const ANON_DISPLAY = '匿名同工';

function validationFailure(result, c) {
  if (result.success) return;
  return c.json({ error: 'Invalid prayer request payload.' }, 400);
}

function loadRequestRow(id) {
  if (typeof id !== 'string' || !id.trim()) return null;
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, authorAccount, authorName, authorAnonymous, topic, title, body, status,
              createdAt, updatedAt
         FROM prayer_requests
        WHERE id = ?`,
    )
    .get(id);
  return row ?? null;
}

function intercessionCount(requestId) {
  const db = getDatabase();
  const row = db
    .prepare('SELECT COUNT(*) AS n FROM prayer_intercessions WHERE requestId = ?')
    .get(requestId);
  return row ? Number(row.n) : 0;
}

function viewerHasPrayed(requestId, account) {
  if (!account) return false;
  const db = getDatabase();
  const row = db
    .prepare('SELECT 1 FROM prayer_intercessions WHERE requestId = ? AND account = ?')
    .get(requestId, account);
  return Boolean(row);
}

/**
 * Project a DB row into the wire shape the client consumes. Hides
 * authorAccount unless the viewer is the author and replaces authorName with
 * the anon sentinel when authorAnonymous is set and the viewer is not the
 * author.
 */
function serializeRequest(row, viewerAccount) {
  const isAuthor = Boolean(viewerAccount) && row.authorAccount === viewerAccount;
  const isAnon = Boolean(row.authorAnonymous);
  return {
    id: row.id,
    // Real name leaks ONLY to the author themselves; everyone else sees the
    // anon sentinel. Non-anon posts are visible to all.
    authorName: isAnon && !isAuthor ? ANON_DISPLAY : row.authorName,
    authorAnonymous: isAnon,
    topic: row.topic,
    title: row.title,
    body: row.body,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    intercessionCount: intercessionCount(row.id),
    currentUserPrayed: viewerHasPrayed(row.id, viewerAccount),
    ...(isAuthor ? { authorAccount: row.authorAccount, isAuthor: true } : {}),
  };
}

export function registerPrayerRoutes(app) {
  app.get('/prayer/requests', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const viewer = sessionContext.session?.account ?? null;

    const statusParam = (c.req.query('status') ?? 'open').toLowerCase();
    const allowed = new Set(['open', 'answered', 'all']);
    const status = allowed.has(statusParam) ? statusParam : 'open';

    const db = getDatabase();
    let rows;
    if (status === 'open') {
      rows = db
        .prepare(
          `SELECT * FROM prayer_requests
            WHERE status = 'open'
            ORDER BY createdAt DESC
            LIMIT 100`,
        )
        .all();
    } else if (status === 'answered') {
      rows = db
        .prepare(
          `SELECT * FROM prayer_requests
            WHERE status = 'answered'
            ORDER BY updatedAt DESC
            LIMIT 100`,
        )
        .all();
    } else {
      rows = db
        .prepare(
          `SELECT * FROM prayer_requests
            ORDER BY
              CASE status WHEN 'open' THEN 0 ELSE 1 END,
              CASE status WHEN 'open' THEN createdAt END DESC,
              CASE status WHEN 'answered' THEN updatedAt END DESC
            LIMIT 100`,
        )
        .all();
    }

    return c.json({ items: rows.map((row) => serializeRequest(row, viewer)) });
  });

  app.post(
    '/prayer/requests',
    zValidator('json', prayerRequestCreateSchema, validationFailure),
    (c) => {
      const sessionContext = getRequestSessionContext(c);
      applyClearedCookieIfNeeded(c, sessionContext);
      const { session } = sessionContext;
      if (!session) {
        return c.json({ error: 'Authentication required.' }, 401);
      }
      const payload = c.req.valid('json');
      const user = findUser(session.account);
      const authorName = (user?.displayName && user.displayName.trim()) || session.account;
      const id = randomUUID();
      const now = new Date().toISOString();
      const db = getDatabase();
      db.prepare(
        `INSERT INTO prayer_requests
           (id, authorAccount, authorName, authorAnonymous, topic, title, body, status, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      ).run(
        id,
        session.account,
        authorName,
        payload.anonymous ? 1 : 0,
        payload.topic.trim(),
        payload.title.trim(),
        payload.body.trim(),
        now,
        now,
      );
      const row = loadRequestRow(id);
      return c.json(serializeRequest(row, session.account));
    },
  );

  app.post('/prayer/requests/:id/intercede', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const id = c.req.param('id');
    const row = loadRequestRow(id);
    if (!row) {
      return c.json({ error: 'Prayer request not found.' }, 404);
    }
    const db = getDatabase();
    db.prepare(
      `INSERT OR IGNORE INTO prayer_intercessions (requestId, account, prayedAt)
       VALUES (?, ?, ?)`,
    ).run(id, session.account, new Date().toISOString());
    return c.json({
      ok: true,
      intercessionCount: intercessionCount(id),
      currentUserPrayed: true,
    });
  });

  app.delete('/prayer/requests/:id/intercede', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const id = c.req.param('id');
    const row = loadRequestRow(id);
    if (!row) {
      return c.json({ error: 'Prayer request not found.' }, 404);
    }
    const db = getDatabase();
    db.prepare('DELETE FROM prayer_intercessions WHERE requestId = ? AND account = ?').run(
      id,
      session.account,
    );
    return c.json({
      ok: true,
      intercessionCount: intercessionCount(id),
      currentUserPrayed: false,
    });
  });

  app.post('/prayer/requests/:id/answered', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const id = c.req.param('id');
    const row = loadRequestRow(id);
    if (!row) {
      return c.json({ error: 'Prayer request not found.' }, 404);
    }
    if (row.authorAccount !== session.account) {
      return c.json({ error: 'Only the author can mark this request answered.' }, 403);
    }
    const db = getDatabase();
    db.prepare(
      `UPDATE prayer_requests SET status = 'answered', updatedAt = ? WHERE id = ?`,
    ).run(new Date().toISOString(), id);
    const updated = loadRequestRow(id);
    return c.json(serializeRequest(updated, session.account));
  });

  app.post('/prayer/requests/:id/reopen', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const id = c.req.param('id');
    const row = loadRequestRow(id);
    if (!row) {
      return c.json({ error: 'Prayer request not found.' }, 404);
    }
    if (row.authorAccount !== session.account) {
      return c.json({ error: 'Only the author can reopen this request.' }, 403);
    }
    const db = getDatabase();
    db.prepare(
      `UPDATE prayer_requests SET status = 'open', updatedAt = ? WHERE id = ?`,
    ).run(new Date().toISOString(), id);
    const updated = loadRequestRow(id);
    return c.json(serializeRequest(updated, session.account));
  });

  app.delete('/prayer/requests/:id', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const id = c.req.param('id');
    const row = loadRequestRow(id);
    if (!row) {
      return c.json({ error: 'Prayer request not found.' }, 404);
    }
    if (row.authorAccount !== session.account) {
      return c.json({ error: 'Only the author can delete this request.' }, 403);
    }
    const db = getDatabase();
    db.prepare('DELETE FROM prayer_requests WHERE id = ?').run(id);
    c.status(204);
    return c.body(null);
  });
}
