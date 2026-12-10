/**
 * 语音房第 2 期 · 代祷「已蒙应允」/「已归档」（app_prayer_share_states；Enos 2026-12-10 批准，SQL 0028 由 Enos 执行）。
 * 起真实后端进程 + 假 Supabase（PostgREST 形状），身份是 Supabase UUID。
 *
 *   已蒙应允   只有发代祷的人能标（匿名发的也行）；可附一句感恩的话（≤140 字、过滤词）；能改回代祷中
 *   一起感恩   为它祷告过的人在代祷墙上看得到 answeredAt + didIntercede
 *   归档       发代祷的人或主持；别的成员不行；能取消
 *   到期归档   发出超过 90 天自动收起（§8 隐私最小化），不删
 *   隐藏       被隐藏的代祷，感恩的话与正文同一规矩
 *   出错       状态表读失败 → 代祷墙照常出来，answersReady=false；写失败 → 502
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
const DB_PATH = path.join(BACKEND_ROOT, '.tmp-test', `prayer-answers-${process.pid}-${Date.now()}.sqlite`);
const ROOM = 'r_answer_1';
const OTHER = 'r_answer_2';

let sb: FakeSupabase;
let proc: ChildProcess | null = null;
let base = '';
let host: ProvisionedUser, bob: ProvisionedUser, carol: ProvisionedUser, dave: ProvisionedUser;
let shareId = '';
let anonId = '';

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
const S = (id: string, tail = '') => `/api/rooms/${ROOM}/prayer/shares/${id}${tail}`;
const wall = async (who: ProvisionedUser) => (await call('GET', `/api/rooms/${ROOM}/prayer`, who)).json;
const shareOf = async (who: ProvisionedUser, id: string) => (await wall(who)).shares.find((s: any) => s.id === id);

before(async () => {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  sb = await startFakeSupabase();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [TSX, 'src/server.ts'], {
    cwd: BACKEND_ROOT,
    env: {
      ...process.env, PORT: String(port), APP_SECRET: 'prayer-answers-secret', GEMINI_API_KEY: 'dummy',
      LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '', AGORA_APP_ID: '', AGORA_APP_CERTIFICATE: '',
      CORS_ORIGINS: '*', NODE_ENV: 'test', DB_PATH, SUPABASE_URL: sb.origin, SUPABASE_SERVICE_ROLE_KEY: 'prayer-answers-service-key',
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
  const mk = (n: string) => provisionUser(DB_PATH, sb, { email: `answer-${n}@example.test`, name: n, role: 'student' });
  [host, bob, carol, dave] = await Promise.all(['host', 'bob', 'carol', 'dave'].map(mk));
  sb.seedTable('app_rooms', [room(ROOM), room(OTHER)]);
  sb.seedTable('app_room_members', [member(ROOM, bob), member(ROOM, carol), member(ROOM, dave), member(OTHER, bob)]);

  const a = await call('POST', `/api/rooms/${ROOM}/prayer/shares`, bob, { text: '求主医治我母亲的腿' });
  shareId = a.json.id;
  const b = await call('POST', `/api/rooms/${ROOM}/prayer/shares`, bob, { text: '为找工作祷告', isAnonymous: true });
  anonId = b.json.id;
  assert.equal((await call('POST', S(shareId, '/intercede'), carol)).status, 200);
});

after(async () => {
  if (proc) {
    const p = proc; proc = null;
    await new Promise<void>(r => { p.once('exit', () => r()); p.kill('SIGTERM'); setTimeout(r, 2000); });
  }
  await sb?.stop();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + s, { force: true });
});

describe('已蒙应允', () => {
  test('一开始都是「代祷中」；answersReady=true', async () => {
    const w = await wall(carol);
    assert.equal(w.answersReady, true);
    const s = w.shares.find((x: any) => x.id === shareId);
    assert.equal(s.answeredAt, null);
    assert.equal(s.archived, false);
  });

  test('★ 只有发代祷的人能标：别的成员、主持都不行', async () => {
    assert.equal((await call('POST', S(shareId, '/answered'), carol, {})).status, 403);
    const h = await call('POST', S(shareId, '/answered'), host, {});
    assert.equal(h.status, 403);
    assert.match(h.json.message, /只有发代祷的人/);
  });

  test('★ 作者标已蒙应允，附一句感恩的话；为它祷告过的人看得到（一起感恩）', async () => {
    const r = await call('POST', S(shareId, '/answered'), bob, { note: ' 复查结果很好，感谢大家 ' });
    assert.equal(r.status, 200);
    assert.ok(r.json.answeredAt > Date.now() - 60_000);
    const seen = await shareOf(carol, shareId);
    assert.ok(seen.answeredAt);
    assert.equal(seen.answerNote, '复查结果很好，感谢大家');
    assert.equal(seen.didIntercede, true);
    const other = await shareOf(dave, shareId);
    assert.ok(other.answeredAt);
    assert.equal(other.didIntercede, false);
    const row = sb.tableRows('app_prayer_share_states').find(x => x.share_id === shareId)!;
    assert.equal(row.room_id, ROOM);
    assert.equal(row.updated_by, bob.supabaseUserId);
  });

  test('感恩的话：太长、有过滤词 → 400，说原因', async () => {
    const long = await call('POST', S(shareId, '/answered'), bob, { note: '谢'.repeat(141) });
    assert.equal(long.status, 400);
    assert.match(long.json.message, /最多 140 个字/);
    const bad = await call('POST', S(shareId, '/answered'), bob, { note: '加我约炮' });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'BLOCKED_TEXT');
  });

  test('★ 匿名发的代祷：作者照样能标，别人仍看不到是谁', async () => {
    assert.equal((await call('POST', S(anonId, '/answered'), bob, {})).status, 200);
    const s = await shareOf(carol, anonId);
    assert.ok(s.answeredAt);
    assert.equal(s.answerNote, null);
    assert.equal(s.userId, null);
    assert.equal(s.authorName, null);
  });

  test('改回代祷中', async () => {
    assert.equal((await call('DELETE', S(anonId, '/answered'), bob)).status, 200);
    const s = await shareOf(carol, anonId);
    assert.equal(s.answeredAt, null);
  });

  test('别的房间的代祷、不存在的 → 404', async () => {
    assert.equal((await call('POST', `/api/rooms/${OTHER}/prayer/shares/${shareId}/answered`, bob, {})).status, 404);
    assert.equal((await call('POST', S('nope', '/answered'), bob, {})).status, 404);
  });
});

describe('归档', () => {
  test('★ 主持能归档、取消归档；归档不影响已蒙应允', async () => {
    assert.equal((await call('POST', S(shareId, '/archive'), host)).status, 200);
    let s = await shareOf(carol, shareId);
    assert.equal(s.archived, true);
    assert.ok(s.answeredAt);
    assert.equal((await call('DELETE', S(shareId, '/archive'), host)).status, 200);
    s = await shareOf(carol, shareId);
    assert.equal(s.archived, false);
    assert.ok(s.answeredAt);
  });

  test('作者能归档；别的成员不行', async () => {
    assert.equal((await call('POST', S(anonId, '/archive'), carol)).status, 403);
    assert.equal((await call('POST', S(anonId, '/archive'), bob)).status, 200);
    assert.equal((await shareOf(dave, anonId)).archived, true);
  });
});

describe('到期归档（§8）', () => {
  test('★ 发出超过 90 天的代祷自动收起（archived + autoArchived）；新的不受影响', async () => {
    const old = {
      id: 'old_share_1', room_id: ROOM, user_id: bob.supabaseUserId, text: '很久以前的代祷', is_anonymous: false,
      created_at: new Date(Date.now() - 91 * 86_400_000).toISOString(), deleted_at: null, hidden_at: null, hidden_by: null,
      hidden_reason: null, client_request_id: null, author_state: 'active',
    };
    sb.seedTable('app_prayer_shares', [...sb.tableRows('app_prayer_shares'), old]);
    const w = await wall(carol);
    const o = w.shares.find((x: any) => x.id === 'old_share_1');
    assert.equal(o.archived, true);
    assert.equal(o.autoArchived, true);
    const fresh = w.shares.find((x: any) => x.id === shareId);
    assert.equal(fresh.autoArchived, false);
  });
});

describe('隐藏与出错', () => {
  test('★ 被隐藏的代祷：感恩的话也只给作者和主持看', async () => {
    assert.equal((await call('POST', S(shareId, '/hide'), host, { reason: 'privacy' })).status, 200);
    assert.equal((await shareOf(carol, shareId)).answerNote, null);
    assert.equal((await shareOf(bob, shareId)).answerNote, '复查结果很好，感谢大家');
    assert.equal((await shareOf(host, shareId)).answerNote, '复查结果很好，感谢大家');
    await call('POST', S(shareId, '/unhide'), host);
  });

  test('★ 状态表读失败 → 代祷墙照常出来，全部按代祷中，answersReady=false', async () => {
    sb.failTable('app_prayer_share_states', 1);
    const r = await call('GET', `/api/rooms/${ROOM}/prayer`, carol);
    assert.equal(r.status, 200);
    assert.equal(r.json.answersReady, false);
    assert.equal(r.json.shares.find((x: any) => x.id === shareId).answeredAt, null);
  });

  test('写失败 → 502，不假装成功', async () => {
    sb.failTable('app_prayer_share_states', 1);
    assert.equal((await call('POST', S(shareId, '/archive'), host)).status, 502);
  });
});
