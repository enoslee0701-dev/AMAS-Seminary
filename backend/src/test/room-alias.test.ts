/**
 * 宣教分享房 · 台上化名（V-DEC5，Enos 2026-12-10 按建议定）。设计文档 §5.9。
 *
 *   只有房主能声明安全模式；没声明的房间不收化名
 *   化名带「化名」标记（服务器拼进显示名）；不能带职分称呼；过滤词照样过
 *   在线名单：别人看到「小李（化名）」、没有头像；主持看到「小李（化名 · 真名）」
 *   公屏：发言署名用化名
 *   房主关掉安全模式 → 化名全部作废
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  startFakeSupabase, provisionUser, freePort, type FakeSupabase, type ProvisionedUser,
} from './helpers/supabaseHarness.js';
import { checkAlias, AliasStore } from '../rooms/aliases.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TSX = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const DB_PATH = path.join(BACKEND_ROOT, '.tmp-test', `room-alias-${process.pid}-${Date.now()}.sqlite`);
const ROOM = 'r_alias_1';

let sb: FakeSupabase;
let proc: ChildProcess | null = null;
let base = '';
let host: ProvisionedUser, bob: ProvisionedUser, carol: ProvisionedUser, mod: ProvisionedUser,
  erin: ProvisionedUser, frank: ProvisionedUser, outsider: ProvisionedUser;

const call = async (method: string, p: string, who: ProvisionedUser, body?: unknown) => {
  const r = await fetch(`${base}${p}`, {
    method,
    headers: { authorization: `Bearer ${who.accessToken}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  try { json = await r.json(); } catch { /* 非 JSON */ }
  return { status: r.status, json };
};
const member = (u: ProvisionedUser, role = 'member') => ({
  room_id: ROOM, user_id: u.supabaseUserId, role, joined_at: new Date(1000).toISOString(), updated_at: new Date(1000).toISOString(),
});
const members = () => sb.tableRows('app_room_members').filter(r => r.room_id === ROOM).map(r => r.user_id);

before(async () => {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  sb = await startFakeSupabase();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [TSX, 'src/server.ts'], {
    cwd: BACKEND_ROOT,
    env: {
      ...process.env, PORT: String(port), APP_SECRET: 'room-alias-secret', GEMINI_API_KEY: 'dummy',
      LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '', AGORA_APP_ID: '', AGORA_APP_CERTIFICATE: '',
      CORS_ORIGINS: '*', NODE_ENV: 'test', DB_PATH, SUPABASE_URL: sb.origin, SUPABASE_SERVICE_ROLE_KEY: 'room-alias-service-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  proc.stdout?.on('data', c => { out += c; });
  proc.stderr?.on('data', c => { out += c; });
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > 20_000) throw new Error(`后端没起来：\n${out}`);
    try { if ((await fetch(`${base}/api/health`)).status === 200) break; } catch { /* 等 */ }
    await new Promise(r => setTimeout(r, 150));
  }
  const mk = (n: string) => provisionUser(DB_PATH, sb, { email: `alias-${n}@example.test`, name: n, role: 'student' });
  [host, bob, carol, mod, erin, frank, outsider] = await Promise.all(['host', 'bob', 'carol', 'mod', 'erin', 'frank', 'outsider'].map(mk));
  sb.seedTable('app_rooms', [{
    id: ROOM, host_type: 'user', host_user_id: host.supabaseUserId, host_orphaned_at: null,
    password_hash: null, password_salt: null, created_at: new Date(1000).toISOString(),
  }]);
  sb.seedTable('app_room_members', [member(bob), member(carol), member(mod, 'moderator')]);
});

after(async () => {
  if (proc) {
    const p = proc; proc = null;
    await new Promise<void>(r => { p.once('exit', () => r()); p.kill('SIGTERM'); setTimeout(r, 2000); });
  }
  await sb?.stop();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + s, { force: true });
});


const hb = (u: ProvisionedUser) => call('POST', `/api/rooms/${ROOM}/presence/heartbeat`, u);
const nameIn = async (viewer: ProvisionedUser, u: ProvisionedUser) => {
  const r = await call('GET', `/api/rooms/${ROOM}/presence`, viewer);
  return r.json.presence.find((p: any) => p.userId === u.supabaseUserId);
};

describe('化名规则（纯逻辑）', () => {
  test('长度、括号、职分称呼、过滤词', () => {
    assert.deepEqual(checkAlias(' 小李 '), { ok: true, alias: '小李' });
    assert.deepEqual(checkAlias(''), { ok: false, code: 'BAD_ALIAS' });
    assert.deepEqual(checkAlias('一二三四五六七八九十十一十二'), { ok: false, code: 'BAD_ALIAS' });
    assert.deepEqual(checkAlias('小李(真名)'), { ok: false, code: 'BAD_ALIAS' });
    assert.deepEqual(checkAlias('王牧师'), { ok: false, code: 'TITLE' });
    assert.deepEqual(checkAlias('张传道'), { ok: false, code: 'TITLE' });
    assert.deepEqual(checkAlias('傻 逼'), { ok: false, code: 'BLOCKED_TEXT' });
    assert.deepEqual(checkAlias(42), { ok: false, code: 'BAD_ALIAS' });
  });

  test('没声明安全模式不收；关掉安全模式化名作废', () => {
    const s = new AliasStore();
    assert.deepEqual(s.setAlias('r', 'u', '小李'), { ok: false, code: 'NOT_SAFETY' });
    s.setSafety('r', true);
    assert.equal(s.setAlias('r', 'u', '小李').ok, true);
    assert.equal(s.publicName('r', 'u', '王某'), '小李（化名）');
    assert.equal(s.publicName('other', 'u', '王某'), '王某');
    s.setSafety('r', false);
    assert.equal(s.aliasOf('r', 'u'), null);
    s.setSafety('r', true);
    assert.equal(s.aliasOf('r', 'u'), null);
  });
});

describe('接口', () => {
  test('★ 没声明安全模式 → 设化名被拒；只有房主能声明', async () => {
    const r = await call('POST', `/api/rooms/${ROOM}/alias`, bob, { alias: '小李' });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'NOT_SAFETY');
    assert.equal((await call('POST', `/api/rooms/${ROOM}/safety`, bob, { on: true })).status, 403);
    assert.equal((await call('POST', `/api/rooms/${ROOM}/safety`, mod, { on: true })).status, 403);
    assert.equal((await call('POST', `/api/rooms/${ROOM}/safety`, host, { on: 'yes' })).status, 400);
    assert.equal((await call('POST', `/api/rooms/${ROOM}/safety`, host, { on: true })).status, 200);
  });

  test('★ 设化名：带职分称呼不行；设好后自己查得到', async () => {
    const t = await call('POST', `/api/rooms/${ROOM}/alias`, bob, { alias: '李牧师' });
    assert.equal(t.status, 400);
    assert.equal(t.json.error, 'TITLE');
    assert.equal((await call('POST', `/api/rooms/${ROOM}/alias`, bob, { alias: '小李' })).json.alias, '小李');
    assert.deepEqual((await call('GET', `/api/rooms/${ROOM}/alias`, bob)).json, { safety: true, alias: '小李' });
    assert.deepEqual((await call('GET', `/api/rooms/${ROOM}/alias`, carol)).json, { safety: true, alias: null });
  });

  test('★ 在线名单：别人看到「小李（化名）」没有头像；主持看到真实账号；没用化名的照旧', async () => {
    assert.equal((await hb(bob)).status, 200);
    assert.equal((await hb(carol)).status, 200);
    const seen = await nameIn(carol, bob);
    assert.equal(seen.name, '小李（化名）');
    assert.equal(seen.alias, true);
    assert.equal(seen.avatar, null);
    assert.equal((await nameIn(host, bob)).name, '小李（化名 · bob）');
    assert.equal((await nameIn(mod, bob)).name, '小李（化名 · bob）');
    assert.equal((await nameIn(bob, carol)).name, 'carol');
  });

  test('★ 公屏发言署名用化名', async () => {
    const r = await call('POST', `/api/rooms/${ROOM}/live/chat`, bob, { text: '为前方的同工祷告' });
    assert.equal(r.status, 200);
    assert.equal(r.json.message.name, '小李（化名）');
    assert.equal(r.json.message.avatar, null);
  });

  test('不用化名 → 名字恢复；房主关掉安全模式 → 化名全部作废', async () => {
    await call('POST', `/api/rooms/${ROOM}/alias`, carol, { alias: '小周' });
    assert.equal((await call('POST', `/api/rooms/${ROOM}/alias`, carol, { alias: null })).json.alias, null);
    assert.equal((await nameIn(bob, carol)).name, 'carol');
    await call('POST', `/api/rooms/${ROOM}/safety`, host, { on: false });
    assert.equal((await nameIn(carol, bob)).name, 'bob');
    assert.deepEqual((await call('GET', `/api/rooms/${ROOM}/alias`, bob)).json, { safety: false, alias: null });
  });
});
