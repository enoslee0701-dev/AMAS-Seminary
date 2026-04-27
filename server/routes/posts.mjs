// Cross-user community posts route. Mirrors the prayer board pattern:
// posts, likes and comments live in their own SQL tables (see migration
// 0004_posts.sql) so every signed-in user sees the same feed instead of
// the per-snapshot view that the legacy code shipped.
//
// Auth gating:
//   - GET /posts is intentionally public (anonymous browsing of the feed
//     is fine; viewers just don't get a `liked` flag).
//   - All mutations require a session cookie.
//
// Permissions:
//   - DELETE /posts/:id: must be the post author.
//   - DELETE /posts/:id/comments/:commentId: must be the comment author OR
//     the post author (so a post owner can moderate their own thread).
//
// Wire shape: the response objects extend CommunityPostPreview / CommunityComment
// from src/types/app.ts so the frontend keeps consuming the same fields. The
// extra metadata (authorAccount, ISO createdAt) is appended for clients that
// want it; existing components ignore the extras.
import { zValidator } from '@hono/zod-validator';
import { randomUUID } from 'node:crypto';
import { getDatabase } from '../db.mjs';
import {
  applyClearedCookieIfNeeded,
  findUser,
  getRequestSessionContext,
} from '../lib/auth.mjs';
import { postCommentCreateSchema, postCreateSchema } from '../schemas.mjs';

const POST_LIST_CAP = 200;
const DEFAULT_BADGE = '校友动态';

function postValidationFailure(result, c) {
  if (result.success) return;
  return c.json({ error: 'Invalid post payload.' }, 400);
}

function commentValidationFailure(result, c) {
  if (result.success) return;
  return c.json({ error: 'Invalid comment payload.' }, 400);
}

function loadPostRow(id) {
  if (typeof id !== 'string' || !id.trim()) return null;
  const db = getDatabase();
  return (
    db
      .prepare(
        `SELECT id, authorAccount, authorName, authorRole, badge, content, courseId,
                voiceRoomId, voiceRoomTitle, createdAt, updatedAt
           FROM community_posts
          WHERE id = ?`,
      )
      .get(id) ?? null
  );
}

function loadCommentRow(commentId) {
  if (typeof commentId !== 'string' || !commentId.trim()) return null;
  const db = getDatabase();
  return (
    db
      .prepare(
        `SELECT id, postId, authorAccount, authorName, content, createdAt
           FROM community_post_comments WHERE id = ?`,
      )
      .get(commentId) ?? null
  );
}

function likeStats(postId, viewer) {
  const db = getDatabase();
  const countRow = db
    .prepare('SELECT COUNT(*) AS n FROM community_post_likes WHERE postId = ?')
    .get(postId);
  const likes = countRow ? Number(countRow.n) : 0;
  if (!viewer) return { likes, liked: false };
  const likedRow = db
    .prepare('SELECT 1 FROM community_post_likes WHERE postId = ? AND account = ?')
    .get(postId, viewer);
  return { likes, liked: Boolean(likedRow) };
}

function loadComments(postId) {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, authorName, content, createdAt
         FROM community_post_comments
        WHERE postId = ?
        ORDER BY createdAt ASC`,
    )
    .all(postId);
  return rows.map((row) => ({
    id: row.id,
    author: row.authorName,
    content: row.content,
    // The wire `time` field stays the original ISO string. The client uses
    // its own helper (src/features/community/relativeTime.ts) to render it.
    time: row.createdAt,
    createdAt: row.createdAt,
  }));
}

function serializePost(row, viewer) {
  const stats = likeStats(row.id, viewer);
  return {
    id: row.id,
    author: row.authorName,
    authorAccount: row.authorAccount,
    role: row.authorRole,
    authorRole: row.authorRole,
    badge: row.badge,
    content: row.content,
    ...(row.courseId ? { courseId: row.courseId } : {}),
    ...(row.voiceRoomId ? { voiceRoomId: row.voiceRoomId } : {}),
    ...(row.voiceRoomTitle ? { voiceRoomTitle: row.voiceRoomTitle } : {}),
    // `time` keeps the wire-compatible string slot CommunityPostPreview needs;
    // we hand it the ISO timestamp and let the client format it.
    time: row.createdAt,
    createdAt: row.createdAt,
    ...(stats),
    comments: loadComments(row.id),
  };
}

export function registerPostsRoutes(app) {
  app.get('/posts', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const viewer = sessionContext.session?.account ?? null;
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT id, authorAccount, authorName, authorRole, badge, content, courseId,
                voiceRoomId, voiceRoomTitle, createdAt, updatedAt
           FROM community_posts
           ORDER BY createdAt DESC
           LIMIT ?`,
      )
      .all(POST_LIST_CAP);
    return c.json({ items: rows.map((row) => serializePost(row, viewer)) });
  });

  app.post('/posts', zValidator('json', postCreateSchema, postValidationFailure), (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const payload = c.req.valid('json');
    const user = findUser(session.account);
    const authorName = (user?.displayName && user.displayName.trim()) || session.account;
    // The author "role" line on a card combines the user's degree with a
    // generic 学员 suffix. We reuse the same convention the snapshot
    // normalizer applies in lib/snapshot.mjs so cards visually match the
    // rest of the app.
    const authorRole = user?.degree ? `${user.degree} 学员` : '亚洲宣教神学院 学员';
    const id = randomUUID();
    const now = new Date().toISOString();
    const db = getDatabase();
    db.prepare(
      `INSERT INTO community_posts
         (id, authorAccount, authorName, authorRole, badge, content, courseId,
          voiceRoomId, voiceRoomTitle, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      session.account,
      authorName,
      authorRole,
      payload.badge?.trim() || DEFAULT_BADGE,
      payload.content.trim(),
      payload.courseId?.trim() || null,
      payload.voiceRoomId?.trim() || null,
      payload.voiceRoomTitle?.trim() || null,
      now,
      now,
    );
    const row = loadPostRow(id);
    return c.json(serializePost(row, session.account));
  });

  app.delete('/posts/:id', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const id = c.req.param('id');
    const row = loadPostRow(id);
    if (!row) {
      return c.json({ error: 'Post not found.' }, 404);
    }
    if (row.authorAccount !== session.account) {
      return c.json({ error: 'Only the author can delete this post.' }, 403);
    }
    const db = getDatabase();
    // FK ON DELETE CASCADE drops likes + comments along with the post.
    db.prepare('DELETE FROM community_posts WHERE id = ?').run(id);
    c.status(204);
    return c.body(null);
  });

  app.post('/posts/:id/like', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const id = c.req.param('id');
    const row = loadPostRow(id);
    if (!row) {
      return c.json({ error: 'Post not found.' }, 404);
    }
    const db = getDatabase();
    const existing = db
      .prepare('SELECT 1 FROM community_post_likes WHERE postId = ? AND account = ?')
      .get(id, session.account);
    if (existing) {
      // Toggle off — the second tap on the heart is "unlike". The wire
      // contract is "POST = toggle"; clients don't track the prior state.
      db.prepare('DELETE FROM community_post_likes WHERE postId = ? AND account = ?').run(
        id,
        session.account,
      );
    } else {
      db.prepare(
        'INSERT INTO community_post_likes (postId, account, likedAt) VALUES (?, ?, ?)',
      ).run(id, session.account, new Date().toISOString());
    }
    return c.json(likeStats(id, session.account));
  });

  app.post(
    '/posts/:id/comments',
    zValidator('json', postCommentCreateSchema, commentValidationFailure),
    (c) => {
      const sessionContext = getRequestSessionContext(c);
      applyClearedCookieIfNeeded(c, sessionContext);
      const { session } = sessionContext;
      if (!session) {
        return c.json({ error: 'Authentication required.' }, 401);
      }
      const postId = c.req.param('id');
      const row = loadPostRow(postId);
      if (!row) {
        return c.json({ error: 'Post not found.' }, 404);
      }
      const payload = c.req.valid('json');
      const user = findUser(session.account);
      const authorName = (user?.displayName && user.displayName.trim()) || session.account;
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      const db = getDatabase();
      db.prepare(
        `INSERT INTO community_post_comments
           (id, postId, authorAccount, authorName, content, createdAt)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, postId, session.account, authorName, payload.content.trim(), createdAt);
      return c.json({
        id,
        author: authorName,
        content: payload.content.trim(),
        time: createdAt,
        createdAt,
      });
    },
  );

  app.delete('/posts/:id/comments/:commentId', (c) => {
    const sessionContext = getRequestSessionContext(c);
    applyClearedCookieIfNeeded(c, sessionContext);
    const { session } = sessionContext;
    if (!session) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const postId = c.req.param('id');
    const commentId = c.req.param('commentId');
    const post = loadPostRow(postId);
    if (!post) {
      return c.json({ error: 'Post not found.' }, 404);
    }
    const comment = loadCommentRow(commentId);
    if (!comment || comment.postId !== postId) {
      return c.json({ error: 'Comment not found.' }, 404);
    }
    const isCommentAuthor = comment.authorAccount === session.account;
    const isPostAuthor = post.authorAccount === session.account;
    if (!isCommentAuthor && !isPostAuthor) {
      return c.json(
        { error: 'Only the comment author or post author can delete this comment.' },
        403,
      );
    }
    const db = getDatabase();
    db.prepare('DELETE FROM community_post_comments WHERE id = ?').run(commentId);
    c.status(204);
    return c.body(null);
  });
}
