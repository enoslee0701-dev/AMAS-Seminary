/**
 * 语音房第 2 期 · 房间资料持久化（app_room_profiles；Enos 2026-12-10 批准建表，SQL 0028 由 Enos 执行）。
 * 起真实后端进程 + 假 Supabase（PostgREST 形状），身份是 Supabase UUID。
 *
 *   主持报资料  大厅登记照旧（内存）＋ 存进表；回 persisted 如实说存没存上
 *   成员看资料  本场登记的优先；本场没登记（如服务器重启后）用存下来的；都没有 → null
 *   不是成员    看不了（有密码的房间资料不外泄）
 *   出错        存失败不影响登记（persisted=false）；读失败 → 502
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

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TSX = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const DB_PATH = path.join(BACKEND_ROOT, '.tmp-test', `room-profiles-${process.pid}-${Date.now()}.sqlite`);
const ROOM = 'r_profile_1';
const SAVED_ONLY = 'r_profile_saved';
const EMPTY = 'r_profile_empty';

let sb: FakeSupabase;
let proc: ChildProcess | null = null;
let base = '';
let host: ProvisionedUser, bob: ProvisionedUser, outsider: ProvisionedUser;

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
const room = (id: string) => ({
  id, host_type: 'user', host_user_id: host.supabaseUserId, host_orphaned_at: null,
  password_hash: null, password_salt: null, created_at: new Date(1000).toISOString(),
});
const member = (roomId: string, u: ProvisionedUser) => ({
  room_id: roomId, user_id: u.supabaseUserId, role: 'member', joined_at: new Date(1000).toISOString(), updated_at: new Date(1000).toISOString(),
});
const profileBody = { theme: 'bible', format: null, title: '约翰福音查经', notice: '今晚读第 3 章', listed: true };

before(async () => {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  sb = await startFakeSupabase();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [TSX, 'src/server.ts'], {
    cwd: BACKEND_ROOT,
    env: {
      ...process.env, PORT: String(port), APP_SECRET: 'room-profiles-secret', GEMINI_API_KEY: 'dummy',
      LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '', AGORA_APP_ID: '', AGORA_APP_CERTIFICATE: '',
      CORS_ORIGINS: '*', NODE_ENV: 'test', DB_PATH, SUPABASE_URL: sb.origin, SUPABASE_SERVICE_ROLE_KEY: 'room-profiles-service-key',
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
  const mk = (n: string) => provisionUser(DB_PATH, sb, { email: `profile-${n}@example.test`, name: n, role: 'student' });
  [host, bob, outsider] = await Promise.all(['host', 'bob', 'outsider'].map(mk));
  sb.seedTable('app_rooms', [room(ROOM), room(SAVED_ONLY), room(EMPTY)]);
  sb.seedTable('app_room_members', [member(ROOM, bob), member(SAVED_ONLY, bob), member(EMPTY, bob)]);
  sb.seedTable('app_room_profiles', [{
    room_id: SAVED_ONLY, theme: 'prayer', format: 'prayer.relay', title: '周三晚祷（存下来的）', announcement: '为宣教士守望',
    listed: false, safety_mode: false, updated_by: host.supabaseUserId, updated_at: new Date(5000).toISOString(),
  }]);
});

after(async () => {
  if (proc) {
    const p = proc; proc = null;
    await new Promise<void>(r => { p.once('exit', () => r()); p.kill('SIGTERM'); setTimeout(r, 2000); });
  }
  await sb?.stop();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + s, { force: true });
});

describe('主持报资料', () => {
  test('★ 登记到大厅，同时存进表；再报一次是更新，不是多一行', async () => {
    const a = await call('PUT', `/api/rooms/${ROOM}/live/profile`, host, profileBody);
    assert.equal(a.status, 200);
    assert.equal(a.json.persisted, true);
    assert.equal(a.json.profile.title, '约翰福音查经');
    const b = await call('PUT', `/api/rooms/${ROOM}/live/profile`, host, { ...profileBody, title: '约翰福音查经 · 第二周', notice: null });
    assert.equal(b.json.persisted, true);
    const rows = sb.tableRows('app_room_profiles').filter(r => r.room_id === ROOM);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.title, '约翰福音查经 · 第二周');
    assert.equal(rows[0]!.announcement, null);
    assert.equal(rows[0]!.theme, 'bible');
    assert.equal(rows[0]!.listed, true);
    assert.equal(rows[0]!.safety_mode, false);
    assert.equal(rows[0]!.updated_by, host.supabaseUserId);
  });

  test('宣教分享：存成安全模式', async () => {
    const r = await call('PUT', `/api/rooms/${EMPTY}/live/profile`, host, { theme: 'mission', format: null, title: '分享会', notice: null, listed: false });
    assert.equal(r.status, 200);
    assert.equal(sb.tableRows('app_room_profiles').find(x => x.room_id === EMPTY)!.safety_mode, true);
    // 收尾：撤下大厅、删掉这行，后面的「都没有」用得上
    await call('DELETE', `/api/rooms/${EMPTY}/live/profile`, host);
    sb.seedTable('app_room_profiles', sb.tableRows('app_room_profiles').filter(x => x.room_id !== EMPTY));
  });

  test('★ 存失败不影响大厅登记；persisted=false 如实说', async () => {
    sb.failTable('app_room_profiles', 1);
    const r = await call('PUT', `/api/rooms/${ROOM}/live/profile`, host, { ...profileBody, title: '存失败的这一次' });
    assert.equal(r.status, 200);
    assert.equal(r.json.persisted, false);
    assert.equal(r.json.profile.title, '存失败的这一次');
  });
});

describe('成员看资料', () => {
  test('★ 本场登记的优先', async () => {
    const r = await call('GET', `/api/rooms/${ROOM}/profile`, bob);
    assert.equal(r.status, 200);
    assert.equal(r.json.source, 'live');
    assert.equal(r.json.profile.title, '存失败的这一次');
  });

  test('★ 本场没登记 → 用存下来的（服务器重启后也在）', async () => {
    const r = await call('GET', `/api/rooms/${SAVED_ONLY}/profile`, bob);
    assert.equal(r.status, 200);
    assert.equal(r.json.source, 'saved');
    assert.deepEqual(r.json.profile, {
      theme: 'prayer', format: 'prayer.relay', title: '周三晚祷（存下来的）', notice: '为宣教士守望', listed: false, updatedAt: 5000,
    });
  });

  test('都没有 → null；不是成员看不了', async () => {
    const r = await call('GET', `/api/rooms/${EMPTY}/profile`, bob);
    assert.equal(r.status, 200);
    assert.equal(r.json.profile, null);
    assert.equal((await call('GET', `/api/rooms/${SAVED_ONLY}/profile`, outsider)).status, 403);
  });

  test('读失败 → 502，不假装「没存过」', async () => {
    sb.failTable('app_room_profiles', 1);
    assert.equal((await call('GET', `/api/rooms/${SAVED_ONLY}/profile`, bob)).status, 502);
  });
});
