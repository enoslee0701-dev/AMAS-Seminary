-- Prayer requests + intercessions schema.
-- Adds the cross-user prayer board: anyone signed in can post a request,
-- everyone signed in can see them, and intercessions are tracked per
-- (request, account) so the same user cannot double-count.

CREATE TABLE IF NOT EXISTS prayer_requests (
  id TEXT PRIMARY KEY,
  authorAccount TEXT NOT NULL,
  authorName TEXT NOT NULL,
  authorAnonymous INTEGER NOT NULL DEFAULT 0,
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'answered'
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS prayer_requests_status_created
  ON prayer_requests(status, createdAt DESC);

CREATE TABLE IF NOT EXISTS prayer_intercessions (
  requestId TEXT NOT NULL,
  account TEXT NOT NULL,
  prayedAt TEXT NOT NULL,
  PRIMARY KEY (requestId, account),
  FOREIGN KEY (requestId) REFERENCES prayer_requests(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS prayer_intercessions_request
  ON prayer_intercessions(requestId);
