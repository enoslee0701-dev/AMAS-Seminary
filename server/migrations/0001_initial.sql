-- Initial schema for AMAS Seminary API.
-- One user row per account, one session per token, one snapshot per account.

CREATE TABLE IF NOT EXISTS users (
  account TEXT PRIMARY KEY,
  passwordHash TEXT NOT NULL,
  displayName TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student',
  degree TEXT NOT NULL,
  createdAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_account ON users (account);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  lastAuthenticatedAt TEXT NOT NULL,
  expiresAt TEXT,
  FOREIGN KEY (account) REFERENCES users (account)
);

CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions (account);

CREATE TABLE IF NOT EXISTS professor_applications (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  institution TEXT,
  focus TEXT NOT NULL,
  submittedAt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted',
  payloadJson TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS snapshots (
  account TEXT PRIMARY KEY,
  snapshotJson TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
