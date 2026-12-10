/**
 * 语音房第 2 期 · 预约（设计文档 §9；Enos 2026-12-10 批准建表，SQL 0028 由 Enos 执行）。
 * 起真实后端进程 + 假 Supabase（PostgREST 形状），身份是 Supabase UUID。
 *
 *   排一场     只有主持；名称 1–40 字、过滤词；时间在现在之后、60 天以内；主题合法；一个房间最多先排 10 场
 *   宣教分享   永远不在大厅显示（不管客户端传什么）
 *   本房列表   成员能看；不是成员看不了
 *   取消       只有主持；只删本房的
 *   大厅       只列「愿意显示」、没密码、房间还在的；能按主题筛
 *   出错       数据库出错 → 502，不假装成功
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
const DB_PATH = path.join(BACKEND_ROOT, '.tmp-test', `room-schedules-${process.pid}-${Date.now()}.sqlite`);
const ROOM = 'r_sched_1';
const LOCKED = 'r_sched_locked';
const OTHER = 'r_sched_other';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let sb: FakeSupabase;
let proc: ChildProcess | null = null;
let base = '';
let host: ProvisionedUser, bob: ProvisionedUser, mod: ProvisionedUser, outsider: ProvisionedUser, otherHost: ProvisionedUser;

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
const room = (id: string, hostId: string, locked = false) => ({
  id, host_type: 'user', host_user_id: hostId, host_orphaned_at: null,
  password_hash: locked ? 'h' : null, password_salt: locked ? 's' : null, created_at: new Date(1000).toISOString(),
});
const member = (roomId: string, u: ProvisionedUser, role = 'member') => ({
  room_id: roomId, user_id: u.supabaseUserId, role, joined_at: new Date(1000).toISOString(), updated_at: new Date(1000).toISOString(),
});
const schedule = (roomId: string, title: string, startsAt: number, theme = 'prayer', listed = true) =>
  call('POST', `/api/rooms/${roomId}/schedules`, roomId === OTHER ? otherHost : host, { title, startsAt, theme, listed });

before(async () => {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  sb = await startFakeSupabase();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [TSX, 'src/server.ts'], {
    cwd: BACKEND_ROOT,
    env: {
      ...process.env, PORT: String(port), APP_SECRET: 'room-schedules-secret', GEMINI_API_KEY: 'dummy',
      LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '', AGORA_APP_ID: '', AGORA_APP_CERTIFICATE: '',
      CORS_ORIGINS: '*', NODE_ENV: 'test', DB_PATH, SUPABASE_URL: sb.origin, SUPABASE_SERVICE_ROLE_KEY: 'room-schedules-service-key',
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
  const mk = (n: string) => provisionUser(DB_PATH, sb, { email: `sched-${n}@example.test`, name: n, role: 'student' });
  [host, bob, mod, outsider, otherHost] = await Promise.all(['host', 'bob', 'mod', 'outsider', 'otherhost'].map(mk));
  sb.seedTable('app_rooms', [room(ROOM, host.supabaseUserId), room(LOCKED, host.supabaseUserId, true), room(OTHER, otherHost.supabaseUserId)]);
  sb.seedTable('app_room_members', [member(ROOM, bob), member(ROOM, mod, 'moderator')]);
});

after(async () => {
  if (proc) {
    const p = proc; proc = null;
    await new Promise<void>(r => { p.once('exit', () => r()); p.kill('SIGTERM'); setTimeout(r, 2000); });
  }
  await sb?.stop();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + s, { force: true });
});

describe('排一场', () => {
  test('★ 主持排一场：存下来，回给前端；同工也能排', async () => {
    const at = Date.now() + DAY;
    const r = await schedule(ROOM, ' 周三晚祷告 ', at);
    assert.equal(r.status, 200);
    assert.equal(r.json.schedule.title, '周三晚祷告');
    assert.equal(r.json.schedule.startsAt, at);
    assert.equal(r.json.schedule.listed, true);
    const row = sb.tableRows('app_room_schedules').find(x => x.title === '周三晚祷告')!;
    assert.equal(row.room_id, ROOM);
    assert.equal(row.theme, 'prayer');
    assert.equal(row.created_by, host.supabaseUserId);
    const m = await call('POST', `/api/rooms/${ROOM}/schedules`, mod, { title: '同工排的', startsAt: at + HOUR, theme: 'praise', listed: false });
    assert.equal(m.status, 200);
    assert.equal(m.json.schedule.listed, false);
  });

  test('成员、外人不能排', async () => {
    const body = { title: '我也想排', startsAt: Date.now() + DAY, theme: 'prayer', listed: true };
    assert.equal((await call('POST', `/api/rooms/${ROOM}/schedules`, bob, body)).status, 403);
    assert.equal((await call('POST', `/api/rooms/${ROOM}/schedules`, outsider, body)).status, 403);
  });

  test('名称、时间、主题不合法 → 400，并说原因', async () => {
    const now = Date.now();
    assert.equal((await schedule(ROOM, '  ', now + DAY)).status, 400);
    assert.equal((await schedule(ROOM, '长'.repeat(41), now + DAY)).status, 400);
    const past = await schedule(ROOM, '过去的', now - HOUR);
    assert.equal(past.status, 400);
    assert.equal(past.json.error, 'BAD_TIME');
    assert.equal((await schedule(ROOM, '太远的', now + 61 * DAY)).status, 400);
    assert.equal((await schedule(ROOM, '不是数字', 'abc' as unknown as number)).status, 400);
    assert.equal((await schedule(ROOM, '主题乱写', now + DAY, 'party')).status, 400);
  });

  test('★ 名称里有过滤词 → 拦下并说原因', async () => {
    const r = await schedule(ROOM, '一起去色情网站', Date.now() + DAY);
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'BLOCKED_TEXT');
    assert.match(r.json.message, /不合适/);
  });

  test('★ 宣教分享：客户端说要在大厅显示，也存成不显示', async () => {
    const r = await schedule(OTHER, '宣教分享会', Date.now() + 2 * DAY, 'mission', true);
    assert.equal(r.status, 200);
    assert.equal(r.json.schedule.listed, false);
    assert.equal(sb.tableRows('app_room_schedules').find(x => x.title === '宣教分享会')!.listed, false);
  });
});

describe('本房列表与取消', () => {
  test('★ 成员看本房还没过去的预约，按时间排；外人看不了', async () => {
    const r = await call('GET', `/api/rooms/${ROOM}/schedules`, bob);
    assert.equal(r.status, 200);
    const titles = r.json.schedules.map((s: any) => s.title);
    assert.deepEqual(titles, ['周三晚祷告', '同工排的']);
    assert.equal((await call('GET', `/api/rooms/${ROOM}/schedules`, outsider)).status, 403);
  });

  test('★ 只有主持能取消；只删得掉本房的', async () => {
    const mine = sb.tableRows('app_room_schedules').find(x => x.title === '同工排的')!;
    const theirs = sb.tableRows('app_room_schedules').find(x => x.title === '宣教分享会')!;
    assert.equal((await call('DELETE', `/api/rooms/${ROOM}/schedules/${mine.id}`, bob)).status, 403);
    assert.equal((await call('DELETE', `/api/rooms/${ROOM}/schedules/not-a-uuid`, host)).status, 400);
    // 用本房的权限删别的房间的预约：不报错，但什么都不删
    assert.equal((await call('DELETE', `/api/rooms/${ROOM}/schedules/${theirs.id}`, host)).status, 200);
    assert.ok(sb.tableRows('app_room_schedules').some(x => x.id === theirs.id));
    assert.equal((await call('DELETE', `/api/rooms/${ROOM}/schedules/${mine.id}`, mod)).status, 200);
    assert.ok(!sb.tableRows('app_room_schedules').some(x => x.id === mine.id));
  });

  test('一个房间最多先排 10 场', async () => {
    const already = sb.tableRows('app_room_schedules').filter(x => x.room_id === ROOM).length;
    for (let i = already; i < 10; i++) assert.equal((await schedule(ROOM, `第${i}场`, Date.now() + (i + 2) * DAY, 'prayer', false)).status, 200);
    const r = await schedule(ROOM, '第11场', Date.now() + 20 * DAY);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'TOO_MANY');
  });
});

describe('大厅「即将开始」', () => {
  test('★ 只列愿意显示、没密码的；宣教分享和不显示的不列', async () => {
    sb.seedTable('app_room_schedules', [
      ...sb.tableRows('app_room_schedules'),
      {
        id: '00000000-0000-4000-8000-000000000001', room_id: LOCKED, theme: 'prayer', title: '有密码的房间',
        starts_at: new Date(Date.now() + DAY).toISOString(), listed: true, created_by: host.supabaseUserId, created_at: new Date().toISOString(),
      },
      {
        id: '00000000-0000-4000-8000-000000000002', room_id: 'r_gone', theme: 'prayer', title: '房间已不在',
        starts_at: new Date(Date.now() + DAY).toISOString(), listed: true, created_by: host.supabaseUserId, created_at: new Date().toISOString(),
      },
      {
        id: '00000000-0000-4000-8000-000000000003', room_id: OTHER, theme: 'mission', title: '偷偷标成显示的宣教',
        starts_at: new Date(Date.now() + DAY).toISOString(), listed: true, created_by: otherHost.supabaseUserId, created_at: new Date().toISOString(),
      },
      {
        id: '00000000-0000-4000-8000-000000000004', room_id: OTHER, theme: 'praise', title: '下周赞美',
        starts_at: new Date(Date.now() + 3 * DAY).toISOString(), listed: true, created_by: otherHost.supabaseUserId, created_at: new Date().toISOString(),
      },
    ]);
    const r = await call('GET', '/api/schedules/upcoming', outsider);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.schedules.map((s: any) => s.title), ['周三晚祷告', '下周赞美']);
  });

  test('按主题筛；乱写的主题当作不筛', async () => {
    const p = await call('GET', '/api/schedules/upcoming?theme=praise', outsider);
    assert.deepEqual(p.json.schedules.map((s: any) => s.title), ['下周赞美']);
    const all = await call('GET', '/api/schedules/upcoming?theme=party', outsider);
    assert.equal(all.json.schedules.length, 2);
  });

  test('数据库出错 → 502，不假装成功', async () => {
    sb.failTable('app_room_schedules', 1);
    const r = await call('GET', '/api/schedules/upcoming', outsider);
    assert.equal(r.status, 502);
  });
});
