/**
 * T-010 · 打开 SQLite，失败时给出明确错误
 *
 * 路径**选哪个**由 dbPath.ts 决定；本模块只负责**打开它**，并在打不开时
 * 把底层异常换成一条说得清的 DbOpenError：
 *
 *   · 点名文件（SQLITE_NOTADB / SQLITE_CANTOPEN 的原始信息里没有路径）
 *   · 保留底层错误码与原始异常（cause），不吞细节
 *   · 给一句该查什么 —— 只建议核对，不建议删除或覆盖文件
 *
 * 连接期的两条 pragma 也算在「打开」里：一个不是 SQLite 的文件在
 * `new Database()` 时并不报错，要到第一次读页（journal_mode）才暴露。
 */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const HINTS: Record<string, string> = {
  SQLITE_NOTADB: '文件存在，但不是 SQLite 数据库（DB_PATH 指错了文件，或文件已损坏）。先核对路径，不要直接删除或覆盖它。',
  SQLITE_CANTOPEN: '路径打不开：可能是一个目录，或上级目录不存在 / 不可写。DB_PATH 应指向一个 .sqlite 文件。',
  EEXIST: '上级路径里有同名的普通文件，无法为数据库创建目录。',
  ENOTDIR: '上级路径里有同名的普通文件，无法为数据库创建目录。',
  EACCES: '没有读写权限。检查文件与上级目录的权限。',
  EPERM: '没有读写权限。检查文件与上级目录的权限。',
  SQLITE_READONLY: '数据库只读。检查文件与上级目录的权限。',
  SQLITE_PERM: '没有读写权限。检查文件与上级目录的权限。',
};

export class DbOpenError extends Error {
  /** 底层错误码，如 SQLITE_NOTADB / SQLITE_CANTOPEN / EEXIST；取不到时为 UNKNOWN。 */
  readonly code: string;
  readonly dbPath: string;

  constructor(dbPath: string, cause: unknown) {
    const code = String((cause as { code?: unknown })?.code ?? 'UNKNOWN');
    const detail = cause instanceof Error ? cause.message.split('\n')[0] : String(cause);
    super(
      '[amas-backend] 无法打开 SQLite 数据库 —— 拒绝启动。\n' +
      `  文件：${dbPath}\n` +
      `  原因：${code} · ${detail}\n` +
      `  ${HINTS[code] ?? '核对 DB_PATH 与文件权限。'}`,
      { cause },
    );
    this.name = 'DbOpenError';
    this.code = code;
    this.dbPath = dbPath;
  }
}

/**
 * 打开（必要时创建）SQLite 库并设置连接级 pragma。
 *
 * `:memory:` 是 better-sqlite3 的原生哨兵值 —— **不要**为它 mkdir。
 *
 * @throws DbOpenError 目录建不出来、文件打不开、或不是 SQLite 数据库。
 */
export function openSqlite(dbPath: string): Database.Database {
  let db: Database.Database | undefined;
  try {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    db = new Database(dbPath);
    // WAL gives much better concurrency for our read-heavy workload, and is
    // no-op for `:memory:` (better-sqlite3 silently ignores it there).
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    return db;
  } catch (err) {
    try { db?.close(); } catch { /* 已经在报错路径上，关不掉也不遮盖原错误 */ }
    throw new DbOpenError(dbPath, err);
  }
}
