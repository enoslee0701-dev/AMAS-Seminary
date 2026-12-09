/**
 * 语音房 2.0 · 房间看板（V-09）：歌词 / 提纲 / 卡片按顺序翻；轮流读经分段与「读完了」。
 * 规则来源：docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md §5.2、§5.3。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBoard, parseBoard, rotationSegments, memoryReciter, BoardStore, BOARD_LIMITS,
  type BoardActor, type BoardResult, type BoardState, type RotationBoard,
} from '../board/store.js';

const host: BoardActor = { userId: 'host', isManager: true };
const a: BoardActor = { userId: 'a', isManager: false };
const b: BoardActor = { userId: 'b', isManager: false };
const empty: BoardState = { roomId: 'r1', revision: 0, board: null };
function ok(r: BoardResult): BoardState {
  if (!r.ok) assert.fail(`expected ok, got ${r.code}`);
  return r.state;
}
const code = (r: BoardResult) => (r.ok ? 'OK' : r.code);
const lyrics = { kind: 'slides', variant: 'lyrics', title: '奇异恩典', items: ['奇异恩典 何等甘甜\n我罪已得赦免', '前我失丧 今被寻回'] };
const rotation = { kind: 'rotation', book: '约翰福音', chapter: 3, verseCount: 31, perPerson: 5, readers: ['a', 'b', 'c'] };

test('分段：31 节、每人 5 节、3 人 → 7 段，按顺序轮转，最后一段到 31 节为止', () => {
  const segs = rotationSegments(rotation as unknown as RotationBoard);
  assert.equal(segs.length, 7);
  assert.deepEqual(segs.slice(0, 4).map(s => [s.userId, s.from, s.to]), [['a', 1, 5], ['b', 6, 10], ['c', 11, 15], ['a', 16, 20]]);
  assert.deepEqual(segs.at(-1), { index: 6, userId: 'a', from: 31, to: 31 });
});

test('解析：歌词保留段内换行；不认识的种类、空项、超长、控制字符一律拒绝', () => {
  const p = parseBoard(lyrics);
  assert.deepEqual(p, { ...lyrics, seconds: [], current: 0 });
  assert.equal(parseBoard({ ...lyrics, variant: 'karaoke' }), null);
  assert.equal(parseBoard({ ...lyrics, items: [] }), null);
  assert.equal(parseBoard({ ...lyrics, items: ['  '] }), null);
  assert.equal(parseBoard({ ...lyrics, items: ['x'.repeat(BOARD_LIMITS.itemMax + 1)] }), null);
  assert.equal(parseBoard({ ...lyrics, items: ['a‮b'] }), null);
  assert.equal(parseBoard({ kind: 'video' }), null);
});

test('解析：灵修步骤必须每步带秒数；轮流读经的人不能重复、节数有边界', () => {
  assert.equal(parseBoard({ kind: 'slides', variant: 'steps', title: '晨更', items: ['读诗篇', '安静'] }), null);
  assert.deepEqual(parseBoard({ kind: 'slides', variant: 'steps', title: '晨更', items: ['读诗篇', '安静'], seconds: [180, 180] })!.kind, 'slides');
  assert.equal(parseBoard({ ...rotation, readers: ['a', 'a'] }), null);
  assert.equal(parseBoard({ ...rotation, readers: [] }), null);
  assert.equal(parseBoard({ ...rotation, verseCount: 0 }), null);
  assert.equal(parseBoard({ ...rotation, perPerson: '5' }), null);
});

test('只有主持能放看板、翻页、收起；revision 每次 + 1；过期 revision 冲突', () => {
  assert.equal(code(applyBoard(empty, a, { type: 'set', board: lyrics })), 'FORBIDDEN');
  let s = ok(applyBoard(empty, host, { type: 'set', board: lyrics }));
  assert.equal(s.revision, 1);
  assert.equal(code(applyBoard(s, a, { type: 'next' })), 'FORBIDDEN');
  s = ok(applyBoard(s, host, { type: 'next' }));
  assert.equal(s.board!.current, 1);
  const r = applyBoard(s, host, { type: 'next' });
  assert.ok(r.ok && !r.changed, '最后一项再翻：不动');
  assert.equal(code(applyBoard(s, host, { type: 'goto', index: 5 })), 'BAD_REQUEST');
  s = ok(applyBoard(s, host, { type: 'goto', index: 0 }));
  assert.equal(code(applyBoard(s, host, { type: 'prev' }, { expectedRevision: 1 })), 'CONFLICT');
  s = ok(applyBoard(s, host, { type: 'clear' }));
  assert.equal(s.board, null);
  assert.equal(code(applyBoard(s, host, { type: 'next' })), 'NOT_FOUND');
});

test('★ 轮流读经：只有正在读的人（或主持）能点「读完了」；读完最后一段即结束', () => {
  let s = ok(applyBoard(empty, host, { type: 'set', board: { ...rotation, verseCount: 12 } }));   // 3 段：a b c
  assert.equal(code(applyBoard(s, b, { type: 'done' })), 'FORBIDDEN');
  s = ok(applyBoard(s, a, { type: 'done' }));
  assert.equal(s.board!.current, 1);
  s = ok(applyBoard(s, b, { type: 'done' }));
  s = ok(applyBoard(s, host, { type: 'done' }));                  // 主持替 c 点
  assert.equal(s.board!.current, 3, '= 段数，表示读完了');
  const r = applyBoard(s, a, { type: 'done' });
  assert.ok(r.ok && !r.changed);
  assert.equal(code(applyBoard(ok(applyBoard(empty, host, { type: 'set', board: lyrics })), a, { type: 'done' })), 'NOT_FOUND');
});

test('存储：变化通知本房订阅者；没人在线满 10 分钟回收', async () => {
  let now = 1_000;
  const store = new BoardStore(() => now);
  const seen: number[] = [];
  store.subscribe('r1', st => seen.push(st.revision));
  store.apply('r1', host, { type: 'set', board: lyrics });
  store.apply('r2', host, { type: 'set', board: lyrics });
  store.apply('r1', host, { type: 'next' });
  assert.deepEqual(seen, [1, 2]);
  now += BOARD_LIMITS.idleGcMs;
  await store.sweepAll(async () => null);
  assert.equal(store.has('r1'), true, '查不到在线人数：不回收');
  await store.sweepAll(async id => (id === 'r1' ? 2 : 0));
  assert.equal(store.has('r1'), true);
  assert.equal(store.has('r2'), false);
  assert.equal(store.get('r2').board, null);
});

// ---------------------------------------------------------------------------
// 背经接龙（V-14）。设计文档 §5.3：主持选一段经文 → 隐藏 → 台上按顺序每人背一节 → 主持点「对」显示该节。
// ---------------------------------------------------------------------------

const memory = { kind: 'memory', book: '诗篇', chapter: 23, from: 1, to: 6, readers: ['a', 'b'] };

test('背经：解析范围与背的人；不存经文；范围越界、倒置、超过 30 节都拒绝', () => {
  assert.deepEqual(parseBoard({ ...memory, text: '不该被存下' }),
    { kind: 'memory', book: '诗篇', chapter: 23, from: 1, to: 6, readers: ['a', 'b'], current: 0 });
  assert.equal(parseBoard({ ...memory, from: 7, to: 6 }), null);
  assert.equal(parseBoard({ ...memory, from: 0 }), null);
  assert.equal(parseBoard({ ...memory, from: 1, to: BOARD_LIMITS.memoryMax + 1 }), null);
  assert.ok(parseBoard({ ...memory, from: 1, to: BOARD_LIMITS.memoryMax }));
  assert.equal(parseBoard({ ...memory, readers: [] }), null);
  assert.equal(parseBoard({ ...memory, readers: ['a', 'a'] }), null);
  assert.equal(parseBoard({ ...memory, book: '诗‮篇' }), null);
});

test('★ 背经：每人一节轮转；只有主持能点「对」（next）推进；背完停在节数；「读完了」不适用', () => {
  assert.equal(memoryReciter({ readers: ['a', 'b'] }, 0), 'a');
  assert.equal(memoryReciter({ readers: ['a', 'b'] }, 3), 'b');
  assert.equal(memoryReciter({ readers: [] }, 0), null);
  let s = ok(applyBoard(empty, host, { type: 'set', board: memory }));
  assert.equal(code(applyBoard(s, a, { type: 'next' })), 'FORBIDDEN');
  assert.equal(code(applyBoard(s, a, { type: 'done' })), 'BAD_REQUEST');
  assert.equal(code(applyBoard(s, host, { type: 'done' })), 'BAD_REQUEST');
  for (let i = 0; i < 6; i++) s = ok(applyBoard(s, host, { type: 'next' }));
  assert.equal(s.board!.current, 6);
  const r = applyBoard(s, host, { type: 'next' });
  assert.ok(r.ok && !r.changed, '背完了再点不动');
  s = ok(applyBoard(s, host, { type: 'prev' }));
  assert.equal(s.board!.current, 5);
});
