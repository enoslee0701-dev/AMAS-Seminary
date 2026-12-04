/**
 * 内容安全（方案 三-4 · S1-04）。起一个没有配数据库的真实进程来测：
 * 类型检查和限流都在碰数据库之前，所以测得到，也不会写任何数据。
 *
 *   图片     按内容认类型；SVG 不收，改个 Content-Type 冒充 PNG 也不收
 *   限流     发帖、试房间密码按人计数，超过就 429
 *   录音     接口关闭
 *   推送     一个人发动态，不再给所有人的手机推送
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freePort } from './helpers/supabaseHarness.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TMP = path.join(BACKEND_ROOT, '.tmp-test', 'content-safety');
const APP_SECRET = 'placeholder-app-secret-content-safety';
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
      DB_PATH: path.join(TMP, 'dev.sqlite'), APP_SECRET, JWT_SECRET: 'placeholder-jwt-secret-for-content-safety-tests-00000',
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

const post = (p: string, body: BodyInit, type = 'application/json') => fetch(`${base}${p}`, {
  method: 'POST', headers: { 'content-type': type, authorization: `Bearer ${APP_SECRET}` }, body,
});
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);

describe('图片上传', () => {
  test('★ SVG 不收', async () => { assert.equal((await post('/api/images', SVG, 'image/svg+xml')).status, 415); });
  test('★ SVG 冒充 PNG 也不收', async () => { assert.equal((await post('/api/images', SVG, 'image/png')).status, 415); });
  test('真的 PNG 过得了类型检查（之后因为没配数据库而 503）', async () => {
    assert.equal((await post('/api/images', PNG, 'image/png')).status, 503);
  });
});

describe('限流', () => {
  test('★ 发帖：第 11 次被拦下', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await post('/api/posts', '{}')).status);
    assert.equal(codes.slice(0, 10).includes(429), false);
    assert.equal(codes[10], 429);
  });
  test('★ 试房间密码：错 10 次之后被拦下', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await post('/api/rooms/validate', '{}')).status);
    assert.equal(codes[10], 429);
  });
});

test('★ 录音接口关闭', async () => {
  assert.equal((await post('/api/recordings', 'x', 'audio/webm')).status, 410);
});

test('★ 发动态不再给所有人推送', () => {
  assert.doesNotMatch(fs.readFileSync(path.join(BACKEND_ROOT, 'src/routes/posts.ts'), 'utf8'), /broadcastToAllUsers/);
});
