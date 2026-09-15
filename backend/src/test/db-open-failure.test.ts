/**
 * T-010 · SQLite 打不开时必须给出明确错误
 *
 * ── 复现 ────────────────────────────────────────────────────────────
 * DB_PATH 显式指定、但指向的东西打不开时，db.ts 原样抛出底层异常：
 *
 *   DB_PATH=<一个不是 SQLite 的文件>   → SqliteError: file is not a database（SQLITE_NOTADB）
 *   DB_PATH=<一个目录>                 → SqliteError: unable to open database file（SQLITE_CANTOPEN）
 *   DB_PATH=<普通文件>/sub.sqlite      → Error: EEXIST: file already exists, mkdir …
 *
 * 前两条的错误里**没有路径**，也不说该查什么 —— 只能靠上面那行启动日志去猜。
 *
 * ── 这里钉住 ────────────────────────────────────────────────────────
 * 打开失败统一抛 DbOpenError：点名文件、给出底层错误码、给一句该查什么，
 * 并保留原始异常作为 cause。进程以非零码退出，不会带着半开的库继续跑。
 *
 * 所有夹具都在 `.tmp-test/` 下，跑完即删；不碰 canonical 数据文件。
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openSqlite, DbOpenError } from '../dbOpen.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '../..');
const TMP = path.join(BACKEND_ROOT, '.tmp-test', 'db-open-failure');
const TSX = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const LOAD_DB = path.join(BACKEND_ROOT, 'src', 'test', 'helpers', 'createFreshDb.ts');

const GARBAGE = path.join(TMP, 'garbage.sqlite');
const GARBAGE_BYTES = 'not a sqlite database — just junk bytes\n'.repeat(8);
const A_DIR = path.join(TMP, 'a-directory');
const A_FILE = path.join(TMP, 'a-file');

interface Ran { code: number | null; stdout: string; stderr: string }

function loadDbWith(dbPath: string): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { ...process.env, DB_PATH: dbPath, NODE_ENV: 'test' };
    const p = spawn(process.execPath, [TSX, LOAD_DB], {
      cwd: BACKEND_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = ''; let stderr = '';
    p.stdout?.on('data', c => { stdout += c.toString(); });
    p.stderr?.on('data', c => { stderr += c.toString(); });
    p.on('error', reject);
    p.on('exit', code => resolve({ code, stdout, stderr }));
  });
}

before(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(A_DIR, { recursive: true });
  fs.writeFileSync(GARBAGE, GARBAGE_BYTES);
  fs.writeFileSync(A_FILE, 'plain file\n');
});

after(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

describe('T-010 · openSqlite 纯调用', () => {
  test('正常路径：:memory: 可开，foreign_keys 已打开', () => {
    const db = openSqlite(':memory:');
    try {
      assert.equal(db.memory, true);
      assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    } finally { db.close(); }
  });

  test('正常路径：不存在的上级目录会被建出来', () => {
    const p = path.join(TMP, 'nested', 'dir', 'ok.sqlite');
    const db = openSqlite(p);
    try {
      assert.ok(fs.existsSync(p));
      assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
    } finally { db.close(); }
  });

  const cases: Array<[string, () => string, RegExp, RegExp]> = [
    ['不是 SQLite 的文件', () => GARBAGE, /^SQLITE_NOTADB$/, /不是 SQLite 数据库/],
    ['目录', () => A_DIR, /^SQLITE_CANTOPEN$/, /应指向一个 \.sqlite 文件/],
    ['上级路径是普通文件', () => path.join(A_FILE, 'sub.sqlite'), /^(EEXIST|ENOTDIR)$/, /同名的普通文件/],
  ];
  for (const [label, dbPath, code, hint] of cases) {
    test(`★ ${label} → DbOpenError（code / dbPath / 提示 / cause 俱全）`, () => {
      assert.throws(() => openSqlite(dbPath()), (err: unknown) => {
        assert.ok(err instanceof DbOpenError, `应为 DbOpenError，实为 ${String(err)}`);
        assert.match(err.code, code);
        assert.equal(err.dbPath, dbPath());
        assert.ok(err.message.includes(`文件：${dbPath()}`));
        assert.match(err.message, hint);
        assert.ok(err.cause instanceof Error, '要保留原始异常');
        return true;
      });
    });
  }

  test('取不到错误码时退回 UNKNOWN 与通用提示，不抛二次异常', () => {
    const err = new DbOpenError('/x.sqlite', 'boom');
    assert.equal(err.code, 'UNKNOWN');
    assert.match(err.message, /核对 DB_PATH 与文件权限/);
  });
});

describe('T-010 · 真进程：db.ts 打不开库时给出明确错误并非零退出', () => {
  const cases: Array<[string, () => string, RegExp]> = [
    ['不是 SQLite 的文件', () => GARBAGE, /SQLITE_NOTADB/],
    ['目录', () => A_DIR, /SQLITE_CANTOPEN/],
    ['上级路径是普通文件', () => path.join(A_FILE, 'sub.sqlite'), /EEXIST|ENOTDIR/],
  ];

  for (const [label, dbPath, code] of cases) {
    test(`★ DB_PATH 指向${label} → 点名文件与错误码，退出码非零`, async () => {
      const r = await loadDbWith(dbPath());
      assert.notEqual(r.code, 0, `应当拒绝启动\nstdout:\n${r.stdout}`);
      assert.match(r.stderr, /无法打开 SQLite 数据库/, `stderr:\n${r.stderr}`);
      assert.ok(r.stderr.includes(`文件：${dbPath()}`), `错误里要点名文件\nstderr:\n${r.stderr}`);
      assert.match(r.stderr, code);
    });
  }

  test('打开失败不改动那个文件（不覆盖、不截断）', async () => {
    await loadDbWith(GARBAGE);
    assert.equal(fs.readFileSync(GARBAGE, 'utf8'), GARBAGE_BYTES);
  });
});
