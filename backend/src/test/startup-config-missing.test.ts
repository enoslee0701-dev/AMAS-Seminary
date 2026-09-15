/**
 * T-022 · production 配置缺失 / 不安全时的启动失败提示（真实进程回归）
 *
 * startup-guard.test.ts 用纯函数把问题清单测全了；issue26 那条真进程用例只覆盖
 * 「三项全缺」。这里补的是**用户在终端里真正看到的那几行**：
 *
 *   1. 三项都有值但都不安全 → 各自给出具体原因，一次列全，退出码 1
 *   2. 只缺一项 → 只报那一项，不连带误报其它项
 *   3. 提示里**绝不回显配置值**（哪怕值被判不合格）—— 启动日志会进容器日志与工单
 *   4. 占位配置齐备 → 门禁放行，进程继续走到打开数据库
 *
 * 全部使用**非秘密占位值**：JWT_SECRET 是一串写明 placeholder 的假值，
 * CORS 用 example.test 保留域名，DB_PATH 指向 .tmp-test 下的一次性文件。
 * 子进程的 env 从零搭起，不继承开发机上的任何真实配置。
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freePort } from './helpers/supabaseHarness.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '../..');
const TMP = path.join(BACKEND_ROOT, '.tmp-test', 'startup-config-missing');
const TSX = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const SERVER = path.join(BACKEND_ROOT, 'src', 'server.ts');

const PLACEHOLDER_JWT = 'placeholder-jwt-secret-for-tests-only-not-a-real-key';   // 52 字符，非秘密
const SHORT_JWT = 'placeholder-short';                                            // 17 字符
const GOOD_CORS = 'https://app.example.test';

interface Ran { code: number | null; out: string; killed: boolean }

/** 只带必要变量起一个进程；`untilLine` 出现即结束（用于放行的那条用例）。 */
async function start(extra: Record<string, string>, untilLine?: RegExp, timeoutMs = 20_000): Promise<Ran> {
  const port = await freePort();
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, HOME: process.env.HOME,
    NODE_ENV: 'production', PORT: String(port), ...extra,
  };
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [TSX, SERVER], { cwd: BACKEND_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let killed = false;
    const timer = setTimeout(() => { killed = true; p.kill('SIGKILL'); }, timeoutMs);
    const onData = (c: Buffer) => {
      out += c.toString();
      if (untilLine && untilLine.test(out) && !killed) { killed = true; p.kill('SIGTERM'); }
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.on('error', reject);
    p.on('exit', code => { clearTimeout(timer); resolve({ code, out, killed }); });
  });
}

const fatalLines = (out: string) => out.split('\n').filter(l => l.includes('✗'));

before(() => { fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true }); });
after(() => { fs.rmSync(TMP, { recursive: true, force: true }); });

describe('T-022 · production 启动失败提示', () => {
  test('★ 三项都有值但都不安全 → 各报具体原因，一次列全，exit 1', async () => {
    const r = await start({ JWT_SECRET: SHORT_JWT, DB_PATH: ':memory:', CORS_ORIGINS: 'http://localhost:5173' });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FATAL: 以 NODE_ENV=production 启动/);
    const lines = fatalLines(r.out);
    assert.equal(lines.length, 3, lines.join('\n'));
    assert.match(lines.find(l => l.includes('JWT_SECRET')) ?? '', /长度仅 17 字符/);
    assert.match(lines.find(l => l.includes('DB_PATH')) ?? '', /:memory:/);
    assert.match(lines.find(l => l.includes('CORS_ORIGINS')) ?? '', /localhost/);
    assert.match(r.out, /共 3 项。修正后重启。/);
    assert.equal(r.out.includes('SQLite:'), false, '门禁之前不得打开数据库');
  });

  test('★ 只缺 CORS_ORIGINS → 只报这一项', async () => {
    const r = await start({ JWT_SECRET: PLACEHOLDER_JWT, DB_PATH: path.join(TMP, 'only-cors.sqlite') });
    assert.equal(r.code, 1, r.out);
    const lines = fatalLines(r.out);
    assert.equal(lines.length, 1, lines.join('\n'));
    assert.match(lines[0], /✗ CORS_ORIGINS: 未设置，将回落到 http:\/\/localhost:5173/);
    assert.match(r.out, /共 1 项/);
    assert.equal(fs.existsSync(path.join(TMP, 'only-cors.sqlite')), false, '被拒绝的启动不得创建数据文件');
  });

  test('★ 提示里不回显任何配置值（被判不合格的也不回显）', async () => {
    const r = await start({ JWT_SECRET: SHORT_JWT, DB_PATH: path.join(TMP, 'secret-dir', 'x.sqlite'), CORS_ORIGINS: 'http://127.0.0.1:9' });
    assert.equal(r.code, 1, r.out);
    assert.equal(r.out.includes(SHORT_JWT), false, 'JWT_SECRET 的值出现在了启动日志里');
    assert.equal(r.out.includes('127.0.0.1:9'), false, 'CORS_ORIGINS 的值出现在了启动日志里');
  });

  test('☐ 占位配置齐备 → 门禁放行，进程继续到打开数据库', async () => {
    const dbPath = path.join(TMP, 'ok.sqlite');
    const r = await start(
      { JWT_SECRET: PLACEHOLDER_JWT, DB_PATH: dbPath, CORS_ORIGINS: GOOD_CORS },
      /\[amas-backend\] SQLite: /,
    );
    assert.equal(r.out.includes('FATAL'), false, r.out);
    assert.equal(fatalLines(r.out).length, 0, r.out);
    assert.ok(r.out.includes(`[amas-backend] SQLite: ${dbPath}`), r.out);
    assert.equal(r.killed, true, '应当是看到数据库日志后由测试结束的进程，而不是自己退出');
  });
});
