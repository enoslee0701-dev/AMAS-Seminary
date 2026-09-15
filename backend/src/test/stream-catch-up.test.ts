/**
 * C-007 · SSE 建连期追赶投递（createStreamCatchUp）
 *
 * roomStream 改为先订阅、再读起始游标与续传。这里钉住那段期间的顺序与去重：
 * 窗口期的实时事件不丢、不早于续传、不与续传重复；关闭后一概不发。
 * 纯内存，不起服务、不连数据库。
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createStreamCatchUp } from '../realtime/streamCatchUp.js';

const ev = (eventId: number) => ({ eventId, roomId: 'prayer_room' });

describe('C-007 · createStreamCatchUp', () => {
  test('★ 窗口期（订阅后、续传前）的实时事件不丢，且排在续传之后发出', () => {
    const sent: number[] = [];
    const c = createStreamCatchUp<ReturnType<typeof ev>>(e => { sent.push(e.eventId); });
    c.onLive(ev(12));            // await currentEventId() 期间到达
    c.onLive(ev(11));            // 乱序到达
    assert.deepEqual(sent, [], '追赶期实时事件先缓冲，不能早于 ready / 续传');
    c.replay([ev(8), ev(9)]);
    c.goLive();
    assert.deepEqual(sent, [8, 9, 11, 12]);
  });

  test('★ 续传与实时重叠的同一 eventId 只发一次', () => {
    const sent: number[] = [];
    const c = createStreamCatchUp<ReturnType<typeof ev>>(e => { sent.push(e.eventId); });
    c.onLive(ev(10));
    c.replay([ev(9), ev(10)]);
    c.goLive();
    assert.deepEqual(sent, [9, 10]);
  });

  test('☐ 追赶结束后实时事件直通', () => {
    const sent: number[] = [];
    const c = createStreamCatchUp<ReturnType<typeof ev>>(e => { sent.push(e.eventId); });
    c.goLive();
    c.onLive(ev(20));
    c.onLive(ev(21));
    assert.deepEqual(sent, [20, 21]);
  });

  test('☐ 关闭后（含追赶期关闭）一概不发，goLive 也不冲刷', () => {
    const sent: number[] = [];
    const c = createStreamCatchUp<ReturnType<typeof ev>>(e => { sent.push(e.eventId); });
    c.onLive(ev(5));
    c.close();
    c.replay([ev(4)]);
    c.goLive();
    c.onLive(ev(6));
    assert.deepEqual(sent, []);
  });
});
