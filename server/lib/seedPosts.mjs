// First-run seed for the community_posts table. When the DB is fresh (no
// post rows) we read /content/community/posts/*.md, parse the frontmatter,
// and insert one row per file so developers don't open the app to an empty
// 校友动态 board. The author for each seeded post is recorded as
// `__seed__:<author-slug>` so it's clearly distinguishable from real
// accounts (and won't collide with any registered user).
//
// The function is idempotent — it only seeds when the table is empty. After
// the first successful seed, subsequent calls are no-ops. Failure to read or
// parse a file aborts the whole seed transaction, so a partial board never
// ships.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { getDatabase } from '../db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Repo root holds the /content tree. server/lib/ -> ../../ to get there.
const contentDir = path.resolve(__dirname, '../../content/community/posts');

function splitFrontmatter(raw) {
  const normalized = raw.replace(/^﻿/, '');
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { yamlText: '', body: normalized };
  return { yamlText: match[1], body: match[2] };
}

function authorSlug(author) {
  // ASCII-only slug for the synthetic seed account. Keep it readable so a
  // human looking at the DB can still tell which file the row came from.
  const ascii = author
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return ascii || 'anonymous';
}

function parsePostFile(filePath) {
  const raw = readFileSync(filePath, 'utf8');
  const { yamlText, body } = splitFrontmatter(raw);
  const data = yamlText ? yaml.load(yamlText) : {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`[seed] ${filePath}: invalid frontmatter`);
  }
  const required = ['id', 'author', 'role', 'time', 'badge'];
  for (const key of required) {
    if (typeof data[key] !== 'string' || !data[key].trim()) {
      throw new Error(`[seed] ${filePath}: missing required string '${key}'`);
    }
  }
  const comments = Array.isArray(data.comments)
    ? data.comments.map((comment, index) => {
        if (!comment || typeof comment !== 'object') {
          throw new Error(`[seed] ${filePath}: comment[${index}] must be object`);
        }
        for (const key of ['id', 'author', 'content', 'time']) {
          if (typeof comment[key] !== 'string') {
            throw new Error(`[seed] ${filePath}: comment[${index}].${key} must be string`);
          }
        }
        return {
          id: comment.id,
          author: comment.author,
          content: comment.content,
          time: comment.time,
        };
      })
    : [];
  return {
    id: data.id,
    author: data.author,
    role: data.role,
    time: data.time,
    badge: data.badge,
    content: body.trim(),
    courseId: typeof data.courseId === 'string' ? data.courseId : null,
    voiceRoomId: typeof data.voiceRoomId === 'string' ? data.voiceRoomId : null,
    voiceRoomTitle: typeof data.voiceRoomTitle === 'string' ? data.voiceRoomTitle : null,
    likes: typeof data.likes === 'number' ? data.likes : 0,
    comments,
  };
}

/**
 * Seed the community_posts table from the Markdown content tree if (and
 * only if) the table is currently empty. Safe to call repeatedly.
 *
 * The seed runs inside a single transaction so a parse error doesn't leave
 * a half-populated board.
 */
export function seedCommunityPostsIfEmpty() {
  const db = getDatabase();
  const existing = db.prepare('SELECT COUNT(*) AS n FROM community_posts').get();
  if (existing && Number(existing.n) > 0) {
    return { seeded: false, count: 0 };
  }
  if (!existsSync(contentDir)) {
    // Content tree isn't shipped (e.g. tests using the bare server). Treat
    // as "nothing to seed" rather than failing.
    return { seeded: false, count: 0 };
  }
  const files = readdirSync(contentDir)
    .filter((name) => name.endsWith('.md'))
    .sort();
  if (files.length === 0) {
    return { seeded: false, count: 0 };
  }

  const parsed = files.map((name) => parsePostFile(path.join(contentDir, name)));

  // Build a deterministic synthetic createdAt ladder so older posts in the
  // file order land older in the DB ordering. Newest file -> newest post.
  const baseEpoch = Date.now() - parsed.length * 1000;
  const rows = parsed.map((post, index) => ({
    ...post,
    authorAccount: `__seed__:${authorSlug(post.author)}`,
    createdAt: new Date(baseEpoch + index * 1000).toISOString(),
  }));

  const insertPost = db.prepare(
    `INSERT INTO community_posts
       (id, authorAccount, authorName, authorRole, badge, content, courseId, voiceRoomId, voiceRoomTitle, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertLike = db.prepare(
    `INSERT INTO community_post_likes (postId, account, likedAt) VALUES (?, ?, ?)`,
  );
  const insertComment = db.prepare(
    `INSERT INTO community_post_comments (id, postId, authorAccount, authorName, content, createdAt)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );

  const tx = db.transaction(() => {
    for (const row of rows) {
      insertPost.run(
        row.id,
        row.authorAccount,
        row.author,
        row.role,
        row.badge,
        row.content,
        row.courseId,
        row.voiceRoomId,
        row.voiceRoomTitle,
        row.createdAt,
        row.createdAt,
      );
      // Synthesize like rows so the displayed `likes` count matches what
      // the Markdown originally claimed. Each pseudo-account is unique
      // (`__seed_like__:<n>`) so the composite PK doesn't collide.
      const likeCount = Math.max(0, Math.floor(row.likes));
      for (let i = 0; i < likeCount; i += 1) {
        insertLike.run(row.id, `__seed_like__:${row.id}:${i}`, row.createdAt);
      }
      for (const comment of row.comments) {
        insertComment.run(
          comment.id,
          row.id,
          `__seed__:${authorSlug(comment.author)}`,
          comment.author,
          comment.content,
          row.createdAt,
        );
      }
    }
  });
  tx();
  return { seeded: true, count: rows.length };
}
