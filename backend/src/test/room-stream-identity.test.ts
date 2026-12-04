/**
 * 房间实时连接每 30 秒复查一次成员身份。成员表存的是 Supabase 编号，
 * 复查时却拿本地用户编号去比 —— 两者不同，普通成员半分钟后就会被断开，
 * 而真正退出房间的人反而可能断不开。
 */
import { test, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { startFakeSupabase, type FakeSupabase } from './helpers/supabaseHarness.js';

const ROOM = 'prayer_room';
const AUTH_ID = '11111111-2222-4333-8444-555555555555';

let sb: FakeSupabase;
let handler: (req: any, res: any) => Promise<void>;
let bus: typeof import('../realtime/roomEvents.js');

before(async () => {
  sb = await startFakeSupabase();
  process.env.DB_PATH = ':memory:';
  process.env.SUPABASE_URL = sb.origin;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 's106-placeholder-service-key';
  bus = await import('../realtime/roomEvents.js');
  const { registerRoomStreamRoutes } = await import('../routes/roomStream.js');
  registerRoomStreamRoutes({ get: (_path: string, ...h: any[]) => { handler = h[h.length - 1]; } } as any);
});
after(async () => { bus?.stopEventPoller(); await sb?.stop(); });

beforeEach(() => {
  sb.seedTable('app_room_realtime_events', []);
  mock.timers.enable({ apis: ['setInterval'] });
});
afterEach(() => { mock.timers.reset(); });

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 10)); };

/** 打开连接，等过一次复查，返回写出去的内容与连接是否被关。 */
const openAndRecheck = async () => {
  const out: string[] = []; let ended = false;
  const closers: (() => void)[] = [];
  const res = {
    status: () => res, set: () => res, write: (s: string) => { out.push(s); return true; },
    end: () => { ended = true; }, on: (_e: string, f: () => void) => { closers.push(f); },
  };
  const req = {
    principal: { kind: 'user', authSource: 'supabase', authId: AUTH_ID, user: { id: 'u_local_42' } },
    params: { roomId: ROOM }, query: {}, on: (_e: string, f: () => void) => { closers.push(f); },
    room: { roomId: ROOM, hostId: 'system', hostUserId: null, isHost: false, isMember: true, isModerator: false, isManager: false },
  };
  await handler(req, res);
  mock.timers.tick(30_000);
  await settle();
  closers.forEach(f => f());
  return { text: out.join(''), ended };
};

const member = { room_id: ROOM, user_id: AUTH_ID, role: 'member', joined_at: new Date(1000).toISOString(), updated_at: new Date(1000).toISOString() };

test('★ 普通成员留在房间里，复查之后连接还在', async () => {
  sb.seedTable('app_room_members', [member]);
  const r = await openAndRecheck();
  assert.equal(r.ended, false, '成员被误断开了');
  assert.ok(!r.text.includes('membership_revoked'));
});

test('退出房间的人，复查之后连接断开', async () => {
  sb.seedTable('app_room_members', []);
  const r = await openAndRecheck();
  assert.equal(r.ended, true);
  assert.ok(r.text.includes('membership_revoked'));
});
