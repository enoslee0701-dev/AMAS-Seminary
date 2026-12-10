/**
 * 语音房 2.0 第 2 期 · 举报与房间黑名单（设计文档 §6.9；Enos 2026-12-10 批准建表，SQL 由 Enos 执行）。
 * 起真实后端进程 + 假 Supabase（PostgREST 形状），身份是 Supabase UUID。
 *
 *   举报     任何成员能举报本房出现过的人；同一人只记一次；不能举报自己；主持看列表，看不到是谁举报的
 *   拉黑     只有主持；不能拉黑房主 / 同工 / 自己；拉黑当场移出本场；期限内进不来，过期了能进
 *   解除     黑名单删掉；本场「已移出」还在（内存），这一场仍进不来
 *   没建表   PostgREST 回 404 → 认作「还没开通」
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
import { StagingRequestError } from '../staging/pgData.js';
import { isMissingTable } from '../staging/roomSafetyStore.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TSX = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const DB_PATH = path.join(BACKEND_ROOT, '.tmp-test', `room-safety-${process.pid}-${Date.now()}.sqlite`);
const ROOM = 'r_safety_1';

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
      ...process.env, PORT: String(port), APP_SECRET: 'room-safety-secret', GEMINI_API_KEY: 'dummy',
      LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '', AGORA_APP_ID: '', AGORA_APP_CERTIFICATE: '',
      CORS_ORIGINS: '*', NODE_ENV: 'test', DB_PATH, SUPABASE_URL: sb.origin, SUPABASE_SERVICE_ROLE_KEY: 'room-safety-service-key',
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
  const mk = (n: string) => provisionUser(DB_PATH, sb, { email: `safety-${n}@example.test`, name: n, role: 'student' });
  [host, bob, carol, mod, erin, frank, outsider] = await Promise.all(['host', 'bob', 'carol', 'mod', 'erin', 'frank', 'outsider'].map(mk));
  sb.seedTable('app_rooms', [{
    id: ROOM, host_type: 'user', host_user_id: host.supabaseUserId, host_orphaned_at: null,
    password_hash: null, password_salt: null, created_at: new Date(1000).toISOString(),
  }]);
  sb.seedTable('app_room_members', [member(bob), member(carol), member(mod, 'moderator')]);
  sb.seedTable('app_room_bans', [
    { room_id: ROOM, user_id: erin.supabaseUserId, banned_by: host.supabaseUserId, until: new Date(Date.now() - 60_000).toISOString(), created_at: new Date(1000).toISOString() },
    { room_id: ROOM, user_id: frank.supabaseUserId, banned_by: host.supabaseUserId, until: null, created_at: new Date(2000).toISOString() },
  ]);
});

after(async () => {
  if (proc) {
    const p = proc; proc = null;
    await new Promise<void>(r => { p.once('exit', () => r()); p.kill('SIGTERM'); setTimeout(r, 2000); });
  }
  await sb?.stop();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + s, { force: true });
});

describe('举报', () => {
  test('★ 成员举报本房的人：记一次；再举报不再新增', async () => {
    const body = { targetUserId: carol.supabaseUserId, kind: 'chat', reason: 'harassment', detail: '公屏骂人' };
    const a = await call('POST', `/api/rooms/${ROOM}/reports`, bob, body);
    assert.equal(a.status, 200);
    assert.equal(a.json.created, true);
    const b = await call('POST', `/api/rooms/${ROOM}/reports`, bob, body);
    assert.equal(b.json.created, false);
    const rows = sb.tableRows('app_room_reports');
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.reporter_user_id, bob.supabaseUserId);
    assert.equal(rows[0]!.status, 'open');
  });

  test('不能举报自己、不在本房的人；原因和类型要合法；补充说明有上限', async () => {
    const r = (b: object) => call('POST', `/api/rooms/${ROOM}/reports`, bob, b);
    assert.equal((await r({ targetUserId: bob.supabaseUserId, kind: 'chat', reason: 'spam' })).status, 400);
    assert.equal((await r({ targetUserId: outsider.supabaseUserId, kind: 'chat', reason: 'spam' })).status, 404);
    assert.equal((await r({ targetUserId: carol.supabaseUserId, kind: 'chat', reason: 'rude' })).status, 400);
    assert.equal((await r({ targetUserId: carol.supabaseUserId, kind: 'video', reason: 'spam' })).status, 400);
    assert.equal((await r({ targetUserId: carol.supabaseUserId, kind: 'chat', reason: 'spam', detail: 'x'.repeat(141) })).status, 400);
    assert.equal((await r({ targetUserId: 'not-a-uuid', kind: 'chat', reason: 'spam' })).status, 400);
  });

  test('可以举报房主', async () => {
    const r = await call('POST', `/api/rooms/${ROOM}/reports`, carol, { targetUserId: host.supabaseUserId, kind: 'voice', reason: 'unsafe' });
    assert.equal(r.status, 200);
  });

  test('★ 主持看举报列表，看不到是谁举报的；成员看不了', async () => {
    assert.equal((await call('GET', `/api/rooms/${ROOM}/reports`, bob)).status, 403);
    const r = await call('GET', `/api/rooms/${ROOM}/reports`, mod);
    assert.equal(r.status, 200);
    assert.ok(r.json.reports.some((x: any) => x.targetUserId === carol.supabaseUserId && x.reason === 'harassment' && x.detail === '公屏骂人'));
    assert.ok(!JSON.stringify(r.json).includes(bob.supabaseUserId));
  });
});

describe('拉黑', () => {
  test('只有主持能拉黑；不能拉黑房主、同工、自己；期限只能是 1 / 7 / 30 天或一直', async () => {
    const ban = (who: ProvisionedUser, userId: string, days: unknown = 7) => call('POST', `/api/rooms/${ROOM}/bans`, who, { userId, days });
    assert.equal((await ban(bob, carol.supabaseUserId)).status, 403);
    assert.equal((await ban(mod, host.supabaseUserId)).status, 403);
    assert.equal((await ban(host, mod.supabaseUserId)).status, 403);
    assert.equal((await ban(host, host.supabaseUserId)).status, 400);
    assert.equal((await ban(host, carol.supabaseUserId, 3)).status, 400);
    assert.ok(members().includes(carol.supabaseUserId));
  });

  test('★ 主持拉黑：当场移出（不再是成员），期限内进不来', async () => {
    const r = await call('POST', `/api/rooms/${ROOM}/bans`, host, { userId: carol.supabaseUserId, days: 7 });
    assert.equal(r.status, 200);
    assert.ok(r.json.until > Date.now() + 6 * 86_400_000);
    assert.ok(!members().includes(carol.supabaseUserId));
    assert.equal((await call('POST', `/api/rooms/${ROOM}/join`, carol, {})).status, 403);
    const bans = await call('GET', `/api/rooms/${ROOM}/bans`, host);
    assert.deepEqual(bans.json.bans.map((b: any) => b.userId).sort(), [carol.supabaseUserId, frank.supabaseUserId].sort());
  });

  test('★ 一直有效的黑名单 → 进不来；已过期的 → 能进', async () => {
    const f = await call('POST', `/api/rooms/${ROOM}/join`, frank, {});
    assert.equal(f.status, 403);
    assert.equal(f.json.error, 'BANNED_FROM_ROOM');
    assert.equal(f.json.until, null);
    assert.equal((await call('POST', `/api/rooms/${ROOM}/join`, erin, {})).status, 200);
  });

  test('解除：从黑名单删掉；被拉黑那一场仍算已移出（下一场才能进）', async () => {
    assert.equal((await call('DELETE', `/api/rooms/${ROOM}/bans/${frank.supabaseUserId}`, bob)).status, 403);
    const r = await call('DELETE', `/api/rooms/${ROOM}/bans/${carol.supabaseUserId}`, host);
    assert.equal(r.status, 200);
    assert.equal(r.json.stillOutThisSession, true);
    const j = await call('POST', `/api/rooms/${ROOM}/join`, carol, {});
    assert.equal(j.json.error, 'REMOVED_FROM_SESSION');
    assert.equal((await call('POST', `/api/rooms/${ROOM}/join`, frank, {})).status, 403);
    await call('DELETE', `/api/rooms/${ROOM}/bans/${frank.supabaseUserId}`, host);
    assert.equal((await call('POST', `/api/rooms/${ROOM}/join`, frank, {})).status, 200);
  });

  test('数据库出错 → 502，不假装成功', async () => {
    sb.failTable('app_room_reports', 1);
    const r = await call('POST', `/api/rooms/${ROOM}/reports`, bob, { targetUserId: mod.supabaseUserId, kind: 'other', reason: 'other' });
    assert.equal(r.status, 502);
  });
});

test('表还没建（PostgREST 404 / PGRST205）认作「还没开通」；别的错不算', () => {
  assert.equal(isMissingTable(new StagingRequestError(404, '{"code":"PGRST205","message":"Could not find the table"}')), true);
  assert.equal(isMissingTable(new StagingRequestError(400, '{"code":"42P01"}')), true);
  assert.equal(isMissingTable(new StagingRequestError(500, 'boom')), false);
  assert.equal(isMissingTable(new Error('x')), false);
});
