import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * better-sqlite3 原生模块自检 —— T-009。
 *
 * 2026-09-14 上午后端测试套整片起不来：`better-sqlite3` 按 Node 22 的 ABI 编过
 * （NODE_MODULE_VERSION 127），机器上是 Node 24（137），`require` 就 ERR_DLOPEN_FAILED。
 * `npm rebuild better-sqlite3` 之后恢复。`scripts/check-sqlite-native.mjs` 把
 * 「能加载 + 内存库最小读写」收成一条 node 命令，这里钉住它的两条承诺：
 *
 * 1. 在当前 Node 下退出码 0，并打印读回的行数
 * 2. 只开 `:memory:` —— 脚本里不出现任何数据库文件路径
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'check-sqlite-native.mjs');

describe('better-sqlite3 原生模块自检', () => {
  it('★ 当前 Node 下加载成功，内存库建表/写/读正确，退出码 0', () => {
    const r = spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status, `stderr:\n${r.stderr}`).toBe(0);
    expect(r.stdout).toMatch(/^SQLITE_NATIVE OK .*NODE_MODULE_VERSION \d+.* rows=3$/m);
  });

  it('☐ 只用 :memory:，不打开任何数据库文件', () => {
    const src = fs.readFileSync(SCRIPT, 'utf8');
    expect(src).toContain("new Database(':memory:')");
    expect(src.match(/new Database\(/g)).toHaveLength(1);
    expect(src).not.toMatch(/\.(db|sqlite3?)['"`]/);
  });
});
