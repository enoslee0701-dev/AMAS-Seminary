/**
 * 语音房 2.0 · 公屏 / 回应 / 提问 / 本场禁言（V-06）。
 * 规则来源：docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md §6.6、§6.8、§6.9。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveStore, LIVE_LIMITS, type LiveActor, type LiveEvent, type LiveResult } from '../live/store.js';

const T0 = 1_700_000_000_000;
const host: LiveActor = { userId: 'host', isManager: true, name: '王弟兄' };
const a: LiveActor = { userId: 'a', isManager: false, name: '李姊妹' };
const b: LiveActor = { userId: 'b', isManager: false, name: '陈弟兄' };

function setup() {
  let now = T0;
  const store = new LiveStore(() => now);
  const events: LiveEvent[] = [];
  store.subscribe('r1', e => events.push(e));
  return { store, events, tick: (ms: number) => { now += ms; }, at: () => now };
}
function val<T>(r: LiveResult<T>): T {
  if (!r.ok) assert.fail(`expected ok, got ${r.code}`);
  return r.value;
}
const code = (r: LiveResult<unknown>) => (r.ok ? 'OK' : r.code);

test('公屏：发出去全房收到；空白压成一个空格；带上发送时的名字', () => {
  const { store, events } = setup();
  const m = val(store.chat('r1', a, '  主内平安\n\n大家好  '));
  assert.equal(m.text, '主内平安 大家好');
  assert.equal(m.name, '李姊妹');
  assert.deepEqual(events, [{ type: 'chat', message: m }]);
  assert.deepEqual(store.recent('r1', b).chat, [m]);
});

test('公屏：空的 400、超过 200 字（按字符，不按字节）拒绝、不是字符串拒绝', () => {
  const { store, tick } = setup();
  assert.equal(code(store.chat('r1', a, '   ')), 'EMPTY');
  assert.equal(code(store.chat('r1', a, '祷'.repeat(LIVE_LIMITS.chatMaxChars + 1))), 'TOO_LONG');
  assert.equal(code(store.chat('r1', a, 42)), 'BAD_REQUEST');
  assert.equal(code(store.chat('r1', a, '🙏'.repeat(LIVE_LIMITS.chatMaxChars))), 'OK');
  tick(LIVE_LIMITS.chatIntervalMs);
  assert.equal(code(store.chat('r1', a, '祷'.repeat(LIVE_LIMITS.chatMaxChars))), 'OK');
});

test('公屏：控制字符与改写方向的字符被拦下（不静默吞掉）', () => {
  const { store } = setup();
  assert.equal(code(store.chat('r1', a, 'abc‮def')), 'BLOCKED_TEXT');
  assert.equal(code(store.chat('r1', a, 'x\u0000y')), 'BLOCKED_TEXT');
});

test('公屏：每人每 3 秒 1 条；别人不受影响', () => {
  const { store, tick } = setup();
  assert.equal(code(store.chat('r1', a, '1')), 'OK');
  assert.equal(code(store.chat('r1', a, '2')), 'RATE_LIMITED');
  assert.equal(code(store.chat('r1', b, '3')), 'OK');
  tick(LIVE_LIMITS.chatIntervalMs);
  assert.equal(code(store.chat('r1', a, '4')), 'OK');
});

test('公屏：只留最近 100 条', () => {
  const { store, tick } = setup();
  for (let i = 0; i < LIVE_LIMITS.chatKeep + 5; i++) {
    val(store.chat('r1', a, `第${i}条`));
    tick(LIVE_LIMITS.chatIntervalMs);
  }
  const chat = store.recent('r1', a).chat;
  assert.equal(chat.length, LIVE_LIMITS.chatKeep);
  assert.equal(chat[0]!.text, '第5条');
});

test('删除：本人可删自己的；别人不能删；主持可删任何一条；删除通知全房', () => {
  const { store, events } = setup();
  const m = val(store.chat('r1', a, '说错了'));
  assert.equal(code(store.deleteChat('r1', b, m.id)), 'FORBIDDEN');
  assert.equal(code(store.deleteChat('r1', a, m.id)), 'OK');
  assert.equal(code(store.deleteChat('r1', a, m.id)), 'NOT_FOUND');
  const m2 = val(store.chat('r1', b, '不合适的话'));
  assert.equal(code(store.deleteChat('r1', host, m2.id)), 'OK');
  assert.deepEqual(events.filter(e => e.type === 'chat_deleted'), [{ type: 'chat_deleted', id: m.id }, { type: 'chat_deleted', id: m2.id }]);
  assert.deepEqual(store.recent('r1', a).chat, []);
});

test('回应：6 种之外的拒绝；每人每秒 1 个；只汇总近 1 分钟的人数（同一人多次只算 1）', () => {
  const { store, tick, events } = setup();
  assert.equal(code(store.react('r1', a.userId, 'fire')), 'BAD_REQUEST');
  assert.deepEqual(val(store.react('r1', a.userId, 'amen')), { people: 1, byKind: { amen: 1 } });
  assert.equal(code(store.react('r1', a.userId, 'amen')), 'RATE_LIMITED');
  tick(1_000);
  val(store.react('r1', a.userId, 'amen'));
  const s = val(store.react('r1', b.userId, 'pray'));
  assert.deepEqual(s, { people: 2, byKind: { amen: 1, pray: 1 } });
  assert.equal(events.filter(e => e.type === 'react').length, 3);
  tick(LIVE_LIMITS.reactionWindowMs);
  assert.deepEqual(store.recent('r1', a).reactions, { people: 0, byKind: {} });
});

test('提问：≤140 字；未回答在前、票多在前；不能给自己投；可以取消', () => {
  const { store, tick } = setup();
  assert.equal(code(store.ask('r1', a, '问'.repeat(LIVE_LIMITS.questionMaxChars + 1), false)), 'TOO_LONG');
  const q1 = val(store.ask('r1', a, '因信称义和行为的关系？', false));
  const q2 = val(store.ask('r1', b, '怎样分辨神的旨意？', false));
  assert.equal(code(store.upvote('r1', a.userId, q1.id, true)), 'BAD_REQUEST');
  assert.equal(val(store.upvote('r1', a.userId, q2.id, true)).votes, 1);
  assert.equal(val(store.upvote('r1', host.userId, q2.id, true)).votes, 2);
  assert.deepEqual(store.recent('r1', host).questions.map(q => q.id), [q2.id, q1.id]);
  val(store.markAnswered('r1', host, q2.id, true));
  assert.deepEqual(store.recent('r1', host).questions.map(q => q.id), [q1.id, q2.id]);
  const v = val(store.upvote('r1', host.userId, q2.id, false));
  assert.equal(v.votes, 1);
  assert.equal(v.votedByMe, false);
  tick(1);
  assert.equal(code(store.ask('r1', a, '再问一个', false)), 'RATE_LIMITED');
});

test('★ 匿名提问：对任何人（包括主持）都不给出提问人；只有本人看到 mine', () => {
  const { store } = setup();
  const q = val(store.ask('r1', a, '我最近很软弱，怎么办？', true));
  for (const viewer of [host, b]) {
    const v = store.recent('r1', viewer).questions[0]!;
    assert.equal(v.userId, null);
    assert.equal(v.name, null);
    assert.equal(v.mine, false);
    assert.ok(!JSON.stringify(store.recent('r1', viewer)).includes('"a"'), '任何字段都不能带出提问人 id');
  }
  assert.equal(store.recent('r1', a).questions[0]!.mine, true);
  assert.equal(q.mine, true);
});

test('提问：只有主持能标已回答；本人或主持可删', () => {
  const { store } = setup();
  const q = val(store.ask('r1', a, '问题', false));
  assert.equal(code(store.markAnswered('r1', b, q.id, true)), 'FORBIDDEN');
  assert.equal(code(store.deleteQuestion('r1', b, q.id)), 'FORBIDDEN');
  assert.equal(code(store.deleteQuestion('r1', host, q.id)), 'OK');
  assert.equal(code(store.deleteQuestion('r1', a, q.id)), 'NOT_FOUND');
});

test('★ 本场禁言：不能发文字、回应、提问、投票；解除后恢复；只有主持能禁；禁言名单只给主持', () => {
  const { store, events } = setup();
  assert.equal(code(store.setBanned('r1', b, a.userId, true)), 'FORBIDDEN');
  assert.equal(code(store.setBanned('r1', host, host.userId, true)), 'BAD_REQUEST');
  val(store.setBanned('r1', host, a.userId, true));
  assert.equal(code(store.chat('r1', a, 'hi')), 'BANNED');
  assert.equal(code(store.react('r1', a.userId, 'amen')), 'BANNED');
  assert.equal(code(store.ask('r1', a, 'q', false)), 'BANNED');
  const q = val(store.ask('r1', b, 'q', false));
  assert.equal(code(store.upvote('r1', a.userId, q.id, true)), 'BANNED');
  assert.equal(store.recent('r1', a).me.banned, true);
  assert.deepEqual(store.recent('r1', a).banned, []);
  assert.deepEqual(store.recent('r1', host).banned, ['a']);
  val(store.setBanned('r1', host, a.userId, false));
  assert.equal(code(store.chat('r1', a, 'hi')), 'OK');
  assert.deepEqual(events.filter(e => e.type === 'banned'), [
    { type: 'banned', userId: 'a', banned: true }, { type: 'banned', userId: 'a', banned: false },
  ]);
});

test('房间之间互不相干：事件只发本房', () => {
  const { store, events } = setup();
  val(store.chat('r2', a, '别的房间'));
  assert.deepEqual(events, []);
  assert.deepEqual(store.recent('r1', a).chat, []);
});

test('本场结束：房里没人在线满 10 分钟才回收（禁言随之失效）；查不到在线人数不回收', async () => {
  const { store, tick } = setup();
  val(store.setBanned('r1', host, a.userId, true));
  tick(LIVE_LIMITS.idleGcMs);
  await store.sweepAll(async () => 3);            // 有人在线：刷新
  tick(LIVE_LIMITS.idleGcMs - 1);
  await store.sweepAll(async () => 0);
  assert.equal(store.has('r1'), true, '没人在线还不到 10 分钟');
  tick(1);
  await store.sweepAll(async () => null);
  assert.equal(store.has('r1'), true, '查不到在线人数：不回收');
  await store.sweepAll(async () => 0);
  assert.equal(store.has('r1'), false);
  assert.equal(store.isBanned('r1', a.userId), false);
});
