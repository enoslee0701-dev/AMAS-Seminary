/**
 * 运维（方案 三-8 · S4-03）：请求日志、错误上报、会检查依赖的健康检查。
 * 起一个没有配数据库的真实进程来测。
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freePort } from './helpers/supabaseHarness.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TMP = path.join(BACKEND_ROOT, '.tmp-test', 'observability');
const APP_SECRET = 'placeholder-app-secret-observability';
const UNSET = ['LIVEKIT_API_SECRET', 'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'AGORA_APP_ID', 'AGORA_APP_CERTIFICATE', 'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY', 'DATABASE_URL', 'ROOM_STORE_URL', 'GEMINI_API_KEY', 'APNS_KEY_PATH', 'APNS_KEY_ID',
  'APNS_TEAM_ID', 'APNS_BUNDLE_ID', 'APNS_PRODUCTION', 'RECORDINGS_ENABLED'];

let proc: ChildProcess; let base = ''; let out = '';

before(async () => {
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [path.join(BACKEND_ROOT, 'node_modules/tsx/dist/cli.mjs'), path.join(BACKEND_ROOT, 'src/server.ts')], {
    cwd: BACKEND_ROOT,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'development', PORT: String(port), HOST: '127.0.0.1',
      DB_PATH: path.join(TMP, 'dev.sqlite'), APP_SECRET, JWT_SECRET: 'placeholder-jwt-secret-for-observability-tests-000000',
      CORS_ORIGINS: 'https://app.example.test', ...Object.fromEntries(UNSET.map(k => [k, ''])),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout!.on('data', c => { out += c; }); proc.stderr!.on('data', c => { out += c; });
  const deadline = Date.now() + 20_000;
  while (!/listening on :\d+/.test(out)) {
    if (proc.exitCode !== null || Date.now() > deadline) throw new Error(`后端没起来：\n${out}`);
    await new Promise(r => setTimeout(r, 100));
  }
});
after(async () => {
  if (proc?.exitCode === null) await new Promise<void>(r => { proc.once('exit', () => r()); proc.kill('SIGTERM'); setTimeout(r, 2000); });
  fs.rmSync(TMP, { recursive: true, force: true });
});


const send = (p: string, body: string) => fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

describe('健康检查', () => {
  test('★ Supabase 没配时，ready 是 503 并说明是哪一项；进程本身仍然活着', async () => {
    const r = await fetch(`${base}/api/health/ready`);
    const body = await r.json() as { ok: boolean; checks: Record<string, boolean> };
    assert.equal(r.status, 503);
    assert.equal(body.checks.localDatabase, true);
    assert.equal(body.checks.supabase, false);
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
  });
});

describe('请求日志', () => {
  test('★ 记方法、路径、状态码；不记查询参数、编号和令牌', async () => {
    const r = await fetch(`${base}/api/courses/0b5c2f6e-1111-4222-8333-444455556666/files?name=secret-query`, { headers: { authorization: 'Bearer not-a-real-token' } });
    const id = r.headers.get('x-request-id');
    assert.match(id ?? '', /^[0-9a-f]{8}$/);
    await new Promise(done => setTimeout(done, 50));
    const line = out.split('\n').find(l => l.includes(`"id":"${id}"`)) ?? '';
    assert.equal(JSON.parse(line).path, '/api/courses/:id/files');
    assert.equal(/secret-query|not-a-real-token|0b5c2f6e/.test(line), false);
  });

  test('★ 请求格式错误：给出 JSON 答复，不带内部路径', async () => {
    const r = await send('/api/client-errors', '{坏的');
    const text = await r.text();
    assert.equal(r.status, 400);
    assert.ok(JSON.parse(text).requestId);
    assert.equal(text.includes('node_modules'), false);
  });
});

describe('App 错误上报', () => {
  test('★ 故意报一次错，日志里看得到；密钥样的内容被抹掉', async () => {
    const r = await send('/api/client-errors', JSON.stringify({ message: 'TypeError: 测试错误 Bearer abcdef123456', where: 'at LibraryView' }));
    assert.equal(r.status, 204);
    await new Promise(done => setTimeout(done, 50));
    const line = out.split('\n').find(l => l.includes('"level":"client-error"')) ?? '';
    assert.match(line, /测试错误/);
    assert.match(line, /LibraryView/);
    assert.equal(line.includes('abcdef123456'), false);
  });
});
