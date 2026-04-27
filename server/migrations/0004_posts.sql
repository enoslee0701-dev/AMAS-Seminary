-- Cross-user community posts schema. The `posts` array inside each user's
-- snapshot was visible only to its owner, which made the 校友动态 feed
-- effectively single-user. These tables move posts, likes and comments out
-- to first-class rows so every signed-in viewer sees the same feed.
--
-- Author identity is captured at write time (denormalized into the row) so
-- a future displayName change doesn't rewrite the historical view; the
-- `authorAccount` foreign-keyed back to `users` (logically — not enforced
-- since the user table sits in 0001 and we don't want a CASCADE on the
-- account itself) is the canonical author handle for permission checks.
--
-- Likes use a composite primary key (postId, account) so a single user
-- "liking twice" is a no-op rather than a duplicate row. Cascading deletes
-- on the child tables clean up when a post is removed.

CREATE TABLE IF NOT EXISTS community_posts (
  id TEXT PRIMARY KEY,
  authorAccount TEXT NOT NULL,
  authorName TEXT NOT NULL,
  authorRole TEXT NOT NULL,
  badge TEXT NOT NULL,
  content TEXT NOT NULL,
  courseId TEXT,
  voiceRoomId TEXT,
  voiceRoomTitle TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS community_posts_created
  ON community_posts(createdAt DESC);

CREATE TABLE IF NOT EXISTS community_post_likes (
  postId TEXT NOT NULL,
  account TEXT NOT NULL,
  likedAt TEXT NOT NULL,
  PRIMARY KEY (postId, account),
  FOREIGN KEY (postId) REFERENCES community_posts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS community_post_comments (
  id TEXT PRIMARY KEY,
  postId TEXT NOT NULL,
  authorAccount TEXT NOT NULL,
  authorName TEXT NOT NULL,
  content TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  FOREIGN KEY (postId) REFERENCES community_posts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS community_post_comments_post
  ON community_post_comments(postId, createdAt ASC);
