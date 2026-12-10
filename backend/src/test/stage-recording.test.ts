/**
 * 语音房第 2 期 · 讲员自录（§5.5 P1；Enos 决定 3：讲员自录本期做，全体录音不做）。
 *
 * 引擎（纯函数）：
 *   §8「录音必须主持开启」（P2-12）：主持没打开「允许讲员自录」时只有主持自己能录；主持关掉 → 正在录的结束；
 *   只有坐在麦位上的人能开始；同时只有一个人；本人或主持能结束；
 *   录音的人下麦（自己下、被请下、下一位、离线、被移出、麦位变少）→ 自动结束。
 * 接口：
 *   默认关闭（12-10 决定记录「讲员自录不用做」）：服务器没设 VOICE_SELF_RECORDING=on → 开始录 / 开关都回 403，视图 recordingEnabled=false；
 *   开通后：全房都看得到 recording（谁在录）；宣教分享 / 房主声明了安全模式的房间 → 不许录。
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  applyCommand, createStage, sweep, isIdle, type Actor, type StageCommand, type StageState, type StageResult,
} from '../stage/engine.js';
import {
  startFakeSupabase, provisionUser, freePort, type FakeSupabase, type ProvisionedUser,
} from './helpers/supabaseHarness.js';

const T0 = 1_700_000_000_000;
const host: Actor = { userId: 'host', isManager: true };
const a: Actor = { userId: 'a', isManager: false };
const b: Actor = { userId: 'b', isManager: false };

function ok(r: StageResult): StageState {
  if (!r.ok) assert.fail(`expected ok, got ${r.code}: ${r.message}`);
  return r.state;
}
const code = (r: StageResult) => (assert.equal(r.ok, false, 'expected failure'), (r as { code: string }).code);
const run = (s: StageState, actor: Actor, cmd: StageCommand, now = T0) => ok(applyCommand(s, actor, cmd, now));
/** 主持打开「允许讲员自录」的新台上（P2-12 起讲员录音要主持先开）。 */
const allowed = () => run(createStage('r1', T0), host, { type: 'allow_recording', on: true });
function bringUp(s: StageState, who: Actor, now = T0): StageState {
  s = run(s, who, { type: 'raise_hand' }, now);
  s = run(s, host, { type: 'approve', userId: who.userId }, now);
  return run(s, who, { type: 'accept_invite' }, now);
}

describe('引擎', () => {
  test('★ 台下的人不能录；上麦后能录，全房状态里记着谁、从什么时候', () => {
    let s = allowed();
    assert.equal(s.recording, null);
    const off = applyCommand(s, a, { type: 'start_recording' }, T0);
    assert.equal(code(off), 'FORBIDDEN');
    assert.match((off as { message: string }).message, /上麦以后/);
    s = bringUp(s, a);
    s = run(s, a, { type: 'start_recording' }, T0 + 5);
    assert.deepEqual(s.recording, { userId: 'a', since: T0 + 5 });
    assert.equal(isIdle(s), false);
  });

  test('同时只有一个人录；同一个人再按一次不变', () => {
    let s = bringUp(bringUp(allowed(), a), b);
    s = run(s, a, { type: 'start_recording' });
    const again = applyCommand(s, a, { type: 'start_recording' }, T0 + 1);
    assert.ok(again.ok && !again.changed);
    assert.equal(code(applyCommand(s, b, { type: 'start_recording' }, T0)), 'RECORDING_BUSY');
  });

  test('★ 本人或主持能结束；别人不能', () => {
    let s = bringUp(bringUp(allowed(), a), b);
    s = run(s, a, { type: 'start_recording' });
    assert.equal(code(applyCommand(s, b, { type: 'stop_recording' }, T0)), 'FORBIDDEN');
    const byHost = run(s, host, { type: 'stop_recording' });
    assert.equal(byHost.recording, null);
    const bySelf = run(s, a, { type: 'stop_recording' });
    assert.equal(bySelf.recording, null);
    const none = applyCommand(bySelf, a, { type: 'stop_recording' }, T0);
    assert.ok(none.ok && !none.changed);
  });

  test('★ 录音的人下麦（任何原因）→ 录音自动结束', () => {
    const rec = run(bringUp(allowed(), a), a, { type: 'start_recording' });
    assert.equal(run(rec, a, { type: 'leave_seat' }).recording, null);
    assert.equal(run(rec, host, { type: 'remove_from_stage', userId: 'a' }).recording, null);
    assert.equal(run(rec, host, { type: 'remove_from_room', userId: 'a' }).recording, null);
    assert.equal(ok(sweep(rec, T0 + 1000, new Set(['host']))).recording, null);
    assert.equal(run(rec, host, { type: 'set_config', seatCount: 1 }).recording?.userId, 'a', '还坐在 1 号麦就不影响');
  });

  test('★ P2-12 主持没开「允许讲员自录」→ 台上的人不能录，主持自己能录；只有主持能开关', () => {
    let s = bringUp(createStage('r1', T0), a);
    assert.equal(s.recordingAllowed, false);
    const no = applyCommand(s, a, { type: 'start_recording' }, T0);
    assert.equal(code(no), 'FORBIDDEN');
    assert.match((no as { message: string }).message, /主持还没有允许/);
    assert.equal(code(applyCommand(s, a, { type: 'allow_recording', on: true }, T0)), 'FORBIDDEN');
    s = run(s, host, { type: 'take_seat', seat: 0 });
    assert.equal(run(s, host, { type: 'start_recording' }).recording?.userId, 'host');
    s = run(s, host, { type: 'allow_recording', on: true });
    assert.equal(run(s, a, { type: 'start_recording' }).recording?.userId, 'a');
  });

  test('★ P2-12 主持关掉「允许讲员自录」→ 正在录的讲员结束；主持自己在录的不受影响', () => {
    let s = run(bringUp(allowed(), a), a, { type: 'start_recording' });
    assert.equal(run(s, host, { type: 'allow_recording', on: false }).recording, null);
    s = run(run(allowed(), host, { type: 'take_seat', seat: 0 }), host, { type: 'start_recording' });
    const off = run(s, host, { type: 'allow_recording', on: false });
    assert.equal(off.recording?.userId, 'host');
    assert.equal(off.recordingAllowed, false);
  });

  test('别的命令不碰录音', () => {
    let s = bringUp(bringUp(allowed(), a), b);
    s = run(s, a, { type: 'start_recording' });
    s = run(s, host, { type: 'mute_all' });
    s = run(s, b, { type: 'leave_seat' });
    assert.equal(s.recording?.userId, 'a');
  });
});

// ───────────────────────────── 接口 ─────────────────────────────

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TSX = path.join(BACKEND_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const DB_PATH = path.join(BACKEND_ROOT, '.tmp-test', `stage-recording-${process.pid}-${Date.now()}.sqlite`);
const ROOM = 'r_rec_1';
const MISSION = 'r_rec_mission';

let sb: FakeSupabase;
let proc: ChildProcess | null = null;
let base = '';
let owner: ProvisionedUser, speaker: ProvisionedUser, listener: ProvisionedUser;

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
const cmd = (roomId: string, who: ProvisionedUser, body: object) => call('POST', `/api/rooms/${roomId}/stage/commands`, who, body);

before(async () => {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  sb = await startFakeSupabase();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [TSX, 'src/server.ts'], {
    cwd: BACKEND_ROOT,
    env: {
      ...process.env, PORT: String(port), APP_SECRET: 'stage-recording-secret', GEMINI_API_KEY: 'dummy',
      LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '', AGORA_APP_ID: '', AGORA_APP_CERTIFICATE: '',
      CORS_ORIGINS: '*', NODE_ENV: 'test', DB_PATH, SUPABASE_URL: sb.origin, SUPABASE_SERVICE_ROLE_KEY: 'stage-recording-service-key',
      VOICE_SELF_RECORDING: 'on',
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
  const mk = (n: string) => provisionUser(DB_PATH, sb, { email: `rec-${n}@example.test`, name: n, role: 'student' });
  [owner, speaker, listener] = await Promise.all(['owner', 'speaker', 'listener'].map(mk));
  const room = (id: string) => ({
    id, host_type: 'user', host_user_id: owner.supabaseUserId, host_orphaned_at: null,
    password_hash: null, password_salt: null, created_at: new Date(1000).toISOString(),
  });
  const member = (roomId: string, u: ProvisionedUser) => ({
    room_id: roomId, user_id: u.supabaseUserId, role: 'member', joined_at: new Date(1000).toISOString(), updated_at: new Date(1000).toISOString(),
  });
  sb.seedTable('app_rooms', [room(ROOM), room(MISSION)]);
  sb.seedTable('app_room_members', [member(ROOM, speaker), member(ROOM, listener), member(MISSION, speaker)]);
});

after(async () => {
  if (proc) {
    const p = proc; proc = null;
    await new Promise<void>(r => { p.once('exit', () => r()); p.kill('SIGTERM'); setTimeout(r, 2000); });
  }
  await sb?.stop();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + s, { force: true });
});

test('开关只认 VOICE_SELF_RECORDING=on；不设、乱设都是关', async () => {
  const { selfRecordingEnabled } = await import('../stage/recordingFlag.js');
  assert.equal(selfRecordingEnabled({}), false);
  assert.equal(selfRecordingEnabled({ VOICE_SELF_RECORDING: 'yes' }), false);
  assert.equal(selfRecordingEnabled({ VOICE_SELF_RECORDING: ' ON ' }), true);
});

describe('接口', () => {
  test('★ 讲员上麦后开始录：听众的台上视图里看得到谁在录；讲员下麦就没了', async () => {
    assert.equal((await cmd(ROOM, owner, { type: 'invite', userId: speaker.supabaseUserId })).status, 200);
    // P2-12：主持先开「允许讲员自录」；台上视图全房看得到这个开关
    assert.equal((await cmd(ROOM, speaker, { type: 'allow_recording', on: true })).status, 403);
    const allowedView = (await cmd(ROOM, owner, { type: 'allow_recording', on: true })).json.stage;
    assert.equal(allowedView.recordingAllowed, true);
    assert.equal(allowedView.recordingEnabled, true);
    assert.equal((await cmd(ROOM, speaker, { type: 'accept_invite' })).status, 200);
    const started = await cmd(ROOM, speaker, { type: 'start_recording' });
    assert.equal(started.status, 200);
    assert.equal(started.json.stage.recording.userId, speaker.supabaseUserId);
    const seen = await call('GET', `/api/rooms/${ROOM}/stage`, listener);
    assert.equal(seen.json.stage.recording.userId, speaker.supabaseUserId);
    assert.equal((await cmd(ROOM, listener, { type: 'start_recording' })).status, 403);
    assert.equal((await cmd(ROOM, listener, { type: 'stop_recording' })).status, 403);
    await cmd(ROOM, speaker, { type: 'leave_seat' });
    assert.equal((await call('GET', `/api/rooms/${ROOM}/stage`, listener)).json.stage.recording, null);
  });

  test('★ 房主声明了安全模式（宣教分享）→ 不许录，说原因', async () => {
    assert.equal((await call('POST', `/api/rooms/${MISSION}/safety`, owner, { on: true })).status, 200);
    await cmd(MISSION, owner, { type: 'allow_recording', on: true });
    await cmd(MISSION, owner, { type: 'invite', userId: speaker.supabaseUserId });
    await cmd(MISSION, speaker, { type: 'accept_invite' });
    const r = await cmd(MISSION, speaker, { type: 'start_recording' });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'RECORDING_OFF');
    assert.match(r.json.message, /安全模式/);
  });

  test('本场登记的主题是宣教分享 → 也不许录', async () => {
    await call('POST', `/api/rooms/${MISSION}/safety`, owner, { on: false });
    assert.equal((await call('PUT', `/api/rooms/${MISSION}/live/profile`, owner,
      { theme: 'mission', format: null, title: '禾场分享', notice: null, listed: false })).status, 200);
    assert.equal((await cmd(MISSION, speaker, { type: 'start_recording' })).json.error, 'RECORDING_OFF');
  });
});
