#!/usr/bin/env node
// better-sqlite3 原生模块自检（T-009）
//
// 只回答两个问题：
//   1. backend/node_modules 里的 better-sqlite3 能不能被**当前这个 Node** 加载
//      （它是按 Node ABI 编译的原生模块，换了 Node 大版本就会 ERR_DLOPEN_FAILED）
//   2. 加载之后，一次最小的建表 / 写 / 读是否正确
//
// 只开 `:memory:` —— 不碰任何 .db 文件，不读真实数据；进程退出即全部消失。
//
// 用法：node scripts/check-sqlite-native.mjs
// 退出码：0 = 可用；1 = 加载失败或读写结果不对（stderr 说明原因与修法）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BACKEND = path.join(ROOT, 'backend');
const runtime = `node ${process.version}（NODE_MODULE_VERSION ${process.versions.modules}）`;

function fail(msg) {
  console.error(`SQLITE_NATIVE FAIL: ${msg}`);
  process.exit(1);
}

let Database;
try {
  Database = createRequire(path.join(BACKEND, 'package.json'))('better-sqlite3');
} catch (err) {
  if (err?.code === 'MODULE_NOT_FOUND') {
    fail(`backend/ 下找不到 better-sqlite3 —— 先在 backend/ 里 npm install（${runtime}）`);
  }
  const abi = /NODE_MODULE_VERSION/.test(String(err?.message));
  fail(
    `${abi ? '原生模块 ABI 与当前 Node 不匹配' : '原生模块加载失败'}（${err?.code ?? 'unknown'}，${runtime}）\n` +
      `  ${String(err?.message).split('\n')[0]}\n` +
      `  修法：cd backend && npm rebuild better-sqlite3`,
  );
}

const db = new Database(':memory:');
try {
  if (!db.memory) fail('数据库不是内存库 —— 本检查只允许 :memory:');

  db.exec('CREATE TABLE probe (id INTEGER PRIMARY KEY, label TEXT NOT NULL)');
  const insert = db.prepare('INSERT INTO probe (label) VALUES (?)');
  const rows = ['alpha', 'beta', 'gamma'];
  db.transaction((labels) => labels.forEach((l) => insert.run(l)))(rows);

  const got = db.prepare('SELECT id, label FROM probe ORDER BY id').all();
  const want = rows.map((label, i) => ({ id: i + 1, label }));
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail(`读回的行不对：want ${JSON.stringify(want)} got ${JSON.stringify(got)}`);
  }

  const { v } = db.prepare('SELECT sqlite_version() AS v').get();
  console.log(`SQLITE_NATIVE OK ${runtime} sqlite ${v} rows=${got.length}`);
} finally {
  db.close();
}
