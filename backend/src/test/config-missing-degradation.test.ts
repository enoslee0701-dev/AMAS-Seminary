/**
 * T-029 · 可选配置缺失时的安全降级（真实进程，非秘密占位配置）
 *
 * T-022 管的是 production 缺**关键**配置时拒绝启动。这里管另一半：
 * 开发 / 联调环境里语音、Gemini、Agora、Supabase 这些**可选**配置缺失或只配了一半时，
 * 进程必须照常起来，各功能如实降级，并且不因此放宽任何东西：
 *
 * ```
 * 启动         照常 listening；日志点名缺哪几项，不回显任何配置值
 * /api/health  features 与各功能真实可用性一致（LiveKit 三项缺一即不可用）
 * 数据面        staging 没配 → 503「Staging database not configured.」，不静默回落 SQLite
 * 语音 token    没配 → 503 VOICE_SERVICE_UNAVAILABLE（服务不可用），不是 500
 * 认证          Supabase 没配时陌生 bearer 一律 401（fail closed），不放行
 * ```
 *
 * 修复前实测的两处不一致：
 *   · /api/health 的 liveKit 只看 url + apiKey，缺 apiSecret 时仍报 true，而 token 端点返回 503
 *   · /api/voice/agora-token 没配 Agora 时抛 500，把 env 变量名当错误信息返回
 *
 * 所有值都是写明 placeholder 的假值；子进程 env 从零搭起。
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freePort } from './helpers/supabaseHarness.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '../..');
const TMP = path.join(BACKEND_ROOT, '.tmp-test', 'config-missing-degradation');
const TSX = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const SERVER = path.join(BACKEND_ROOT, 'src', 'server.ts');

const APP_SECRET = 'placeholder-app-secret-t029-not-real';
const LIVEKIT_KEY = 'placeholder-livekit-key-t029';
const LIVEKIT_URL = 'wss://livekit.example.test';
/** 本测试要求「没配」的键 —— 全部显式置空，挡住 backend/.env */
const UNSET_KEYS = [
  'LIVEKIT_API_SECRET', 'AGORA_APP_ID', 'AGORA_APP_CERTIFICATE',
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'DATABASE_URL', 'ROOM_STORE_URL',
  'GEMINI_API_KEY', 'APNS_KEY_PATH', 'APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_BUNDLE_ID', 'APNS_PRODUCTION',
];

let proc: ChildProcess;
let base = '';
let out = '';

before(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [TSX, SERVER], {
    cwd: BACKEND_ROOT,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME,
      NODE_ENV: 'development', PORT: String(port), HOST: '127.0.0.1',
      DB_PATH: path.join(TMP, 'dev.sqlite'),
      APP_SECRET, JWT_SECRET: 'placeholder-jwt-secret-for-t029-tests-only-000000',
      CORS_ORIGINS: 'https://app.example.test',
      LIVEKIT_URL, LIVEKIT_API_KEY: LIVEKIT_KEY,          // 故意缺 LIVEKIT_API_SECRET
      /* config.ts 的 dotenv 会拿 backend/.env 补齐「env 里没有的键」，不传等于没隔离。
         要模拟「没配」就得显式给空串：dotenv 不覆盖已有键，envOr 把空串当未配置（T-034） */
      ...Object.fromEntries(UNSET_KEYS.map(k => [k, ''])),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout!.on('data', c => { out += c.toString(); });
  proc.stderr!.on('data', c => { out += c.toString(); });
  const deadline = Date.now() + 20_000;
  while (!/listening on :\d+/.test(out)) {
    if (proc.exitCode !== null) throw new Error(`后端提前退出（${proc.exitCode}）：\n${out}`);
    if (Date.now() > deadline) throw new Error(`后端 20s 内没起来：\n${out}`);
    await new Promise(r => setTimeout(r, 100));
  }
  /* 启动日志是在 listening 回调里接着打的，等它写完 */
  await new Promise(r => setTimeout(r, 300));
});

after(async () => {
  if (proc && proc.exitCode === null) {
    await new Promise<void>(resolve => { proc.once('exit', () => resolve()); proc.kill('SIGTERM'); setTimeout(resolve, 2000); });
  }
  fs.rmSync(TMP, { recursive: true, force: true });
});

async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, {
    method, headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* 非 JSON */ }
  return { status: res.status, text, json };
}

describe('T-029 · 可选配置缺失时的安全降级', () => {
  test('☐ 进程照常起来；日志点名缺失项，不回显任何配置值', () => {
    assert.match(out, /VOICE SERVICE NOT READY — missing: LIVEKIT_API_SECRET/);
    assert.match(out, /gemini configured: false/);
    assert.match(out, /IDENTITY: SUPABASE NOT CONFIGURED/);
    for (const v of [APP_SECRET, LIVEKIT_KEY]) {
      assert.equal(out.includes(v), false, `启动日志回显了配置值：${v}`);
    }
  });

  test('★ /api/health 的 features 与真实可用性一致：LiveKit 缺 secret 即不可用', async () => {
    const r = await call('GET', '/api/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.features, { gemini: false, liveKit: false }, r.text);
  });

  test('☐ staging 没配：数据面 503，不静默回落 SQLite', async () => {
    const r = await call('GET', '/api/announcements');
    assert.equal(r.status, 503, r.text);
    assert.deepEqual(r.json, { error: 'Staging database not configured.' });
  });

  test('★ Agora 没配：token 端点 503 VOICE_SERVICE_UNAVAILABLE，不是 500、不回吐 env 变量名', async () => {
    const r = await call('POST', '/api/voice/agora-token', { channelName: 'prayer_room', uid: 'u1' },
      { authorization: `Bearer ${APP_SECRET}` });
    assert.equal(r.status, 503, r.text);
    assert.deepEqual(r.json, { error: 'VOICE_SERVICE_UNAVAILABLE' });
    assert.equal(r.text.includes('AGORA_APP'), false);
  });

  test('☐ Supabase 没配：陌生 bearer 一律 401，不因缺配置放行', async () => {
    const r = await call('POST', '/api/voice/agora-token', { channelName: 'prayer_room', uid: 'u1' },
      { authorization: 'Bearer placeholder-not-a-valid-token' });
    assert.equal(r.status, 401, r.text);
    const none = await call('POST', '/api/voice/agora-token', { channelName: 'prayer_room', uid: 'u1' });
    assert.equal(none.status, 401, none.text);
  });

  test('☐ 以上请求之后进程仍在运行', () => {
    assert.equal(proc.exitCode, null, out);
  });
});
