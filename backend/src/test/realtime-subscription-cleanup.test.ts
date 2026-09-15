/**
 * T-026 · realtime 订阅清理与重复监听防护
 *
 * `subscribeRoom(roomId, fn)` 返回取消函数。原实现：
 *
 * ```ts
 * return () => {
 *   set!.delete(fn);
 *   if (set!.size === 0) listeners.delete(roomId);   // ← 删的是「这个 roomId 现在的那一份」
 * };
 * ```
 *
 * 取消函数闭包里拿的是**订阅那一刻**的 Set。若它被调用第二次，而这期间该房间的 Set
 * 已经因为别的连接重新订阅而重建，第二次调用会发现旧 Set 为空，于是把**新的**
 * Set 整个从 Map 里删掉 —— 另一条 SSE 连接从此收不到任何事件，且不会报错。
 * `roomStream` 靠 `cleaned` 标志只调一次，暂时没踩到；但防护不应只靠调用方自觉。
 *
 * 这里钉住：
 *   1. 同一个 fn 重复订阅只算一个监听，事件只投一次
 *   2. 取消函数重复调用是安全的 —— 不会误删别的连接的订阅（修复前红）
 *   3. 取消一个订阅不影响同房间其他订阅，也不影响其他房间
 *
 * 事件经 fake Supabase 真实走 emitRoomEvent → dispatch，不连真实数据库。
 */
import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startFakeSupabase, type FakeSupabase } from './helpers/supabaseHarness.js';

const TABLE = 'app_room_realtime_events';
const ROOM = 'prayer_room';
const ROOM_B = 'praise_room';

let sb: FakeSupabase;
let bus: typeof import('../realtime/roomEvents.js');

before(async () => {
  sb = await startFakeSupabase();
  sb.seedTable('app_rooms', [ROOM, ROOM_B].map(id => ({
    id, host_type: 'system', host_user_id: null, host_orphaned_at: null,
    password_hash: null, password_salt: null, created_at: new Date(1000).toISOString(),
  })));
  process.env.DB_PATH = ':memory:';
  process.env.SUPABASE_URL = sb.origin;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 't026-placeholder-service-key';
  bus = await import('../realtime/roomEvents.js');
});

after(async () => {
  bus?.stopEventPoller();
  await sb?.stop();
});

beforeEach(() => {
  bus.stopEventPoller();
  sb.seedTable(TABLE, []);
  bus.__testing.clearDedupe();
});

const emit = async (roomId = ROOM) => {
  const e = await bus.emitRoomEvent(roomId, 'prayer.changed', `p-${Date.now()}`);
  assert.ok(e, '前置条件：事件应写入成功');
  return e!;
};

describe('T-026 · subscribeRoom 清理与重复监听', () => {
  test('★ 同一个 fn 重复订阅只算一个监听：事件只投一次；取消一次即全部取消', async () => {
    const got: number[] = [];
    const fn = (e: { eventId: number }) => { got.push(e.eventId); };
    const off1 = bus.subscribeRoom(ROOM, fn);
    const off2 = bus.subscribeRoom(ROOM, fn);

    const e1 = await emit();
    assert.deepEqual(got, [e1.eventId]);

    off1();
    await emit();
    assert.deepEqual(got, [e1.eventId], 'Set 语义：同一个 fn 只有一个监听，取消一次就没了');
    off2();   // 再取消一次也不应出错
  });

  test('★ 取消函数重复调用不得误删别的连接的订阅（修复前：另一条连接从此收不到事件）', async () => {
    const a: number[] = [];
    const offA = bus.subscribeRoom(ROOM, e => { a.push(e.eventId); });
    offA();                                   // 房间里没人了，Set 被移除

    const b: number[] = [];
    const offB = bus.subscribeRoom(ROOM, e => { b.push(e.eventId); });   // 新连接，新 Set
    try {
      offA();                                 // 旧连接的取消函数又被调了一次
      const e = await emit();
      assert.deepEqual(b, [e.eventId], '新连接的订阅被旧连接的重复取消误删了');
      assert.deepEqual(a, []);
    } finally { offB(); }
  });

  test('☐ 取消一个订阅不影响同房间其他订阅，也不影响其他房间', async () => {
    const a: number[] = []; const b: number[] = []; const other: number[] = [];
    const offA = bus.subscribeRoom(ROOM, e => { a.push(e.eventId); });
    const offB = bus.subscribeRoom(ROOM, e => { b.push(e.eventId); });
    const offOther = bus.subscribeRoom(ROOM_B, e => { other.push(e.eventId); });
    try {
      offA();
      const e = await emit(ROOM);
      const eb = await emit(ROOM_B);
      assert.deepEqual(a, []);
      assert.deepEqual(b, [e.eventId]);
      assert.deepEqual(other, [eb.eventId]);
    } finally { offB(); offOther(); }
  });
});
