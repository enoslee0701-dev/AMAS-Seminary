import Database from 'better-sqlite3';
import { existsSync, readdirSync, readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedCommunityPostsIfEmpty } from './lib/seedPosts.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function resolveDataDir() {
  if (process.env.AMAS_API_DATA_DIR) {
    return path.resolve(__dirname, process.env.AMAS_API_DATA_DIR);
  }
  return path.join(__dirname, 'data');
}

export function ensureDataDir(dir) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * Apply any migrations from server/migrations/*.sql that haven't been applied yet.
 */
function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      appliedAt TEXT NOT NULL
    );
  `);

  const migrationsDir = path.join(__dirname, 'migrations');
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  const appliedVersions = new Set(
    db
      .prepare('SELECT version FROM schema_migrations')
      .all()
      .map((row) => row.version),
  );

  for (const file of files) {
    const match = /^(\d+)/.exec(file);
    if (!match) continue;
    const version = Number(match[1]);
    if (appliedVersions.has(version)) continue;

    const sql = readFileSync(path.join(migrationsDir, file), 'utf8');
    const apply = db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, appliedAt) VALUES (?, ?)').run(
        version,
        new Date().toISOString(),
      );
    });
    apply();
  }
}

let singleton = null;

/**
 * Create (or return) the shared SQLite connection with migrations applied.
 *
 * After migrations run on a fresh database, the community_posts table is
 * seeded once from /content/community/posts/*.md so dev environments don't
 * stare at an empty 校友动态 board. The seeder is idempotent — once any
 * post row exists, it's a no-op.
 */
export function getDatabase() {
  if (singleton) return singleton;

  const dataDir = resolveDataDir();
  ensureDataDir(dataDir);
  const dbPath = path.join(dataDir, 'amas.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  singleton = db;

  // Seed must run AFTER `singleton` is set since seedCommunityPostsIfEmpty
  // calls back into getDatabase(). Failures bubble up — a broken content
  // tree should fail loudly at startup rather than ship an empty board.
  seedCommunityPostsIfEmpty();
  return singleton;
}

/**
 * Close and clear the shared SQLite connection. Primarily for tests.
 */
export function closeDatabase() {
  if (singleton) {
    try {
      singleton.close();
    } catch {
      // Ignore close errors — best effort.
    }
    singleton = null;
  }
}
