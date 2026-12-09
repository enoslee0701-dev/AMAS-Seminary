/**
 * 语音房 2.0 · Stage 引擎单测（V-02）。
 * 规则来源：docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md §6.4。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCommand, createStage, sweep, canPublish, seatOf, currentSpeaker, isIdle,
  STAGE_LIMITS, type Actor, type StageCommand, type StageState, type StageResult,
} from '../stage/engine.js';

const T0 = 1_700_000_000_000;
const host: Actor = { userId: 'host', isManager: true };
const mod: Actor = { userId: 'mod', isManager: true };
const a: Actor = { userId: 'a', isManager: false };
const b: Actor = { userId: 'b', isManager: false };
const c: Actor = { userId: 'c', isManager: false };
const d: Actor = { userId: 'd', isManager: false };

function ok(r: StageResult): StageState {
  if (!r.ok) assert.fail(`expected ok, got ${r.code}: ${r.message}`);
  return r.state;
}
function code(r: StageResult): string {
  assert.equal(r.ok, false, 'expected failure');
  return (r as { code: string }).code;
}
function run(s: StageState, actor: Actor, cmd: StageCommand, now = T0): StageState {
  return ok(applyCommand(s, actor, cmd, now));
}
/** 走完「举手 → 同意 → 接受」把某人请上麦。 */
function bringUp(s: StageState, who: Actor, now = T0): StageState {
  s = run(s, who, { type: 'raise_hand' }, now);
  s = run(s, host, { type: 'approve', userId: who.userId }, now);
  return run(s, who, { type: 'accept_invite' }, now);
}

test('默认：申请麦、8 个发言位 + 主持位，全部空', () => {
  const s = createStage('r1', T0);
  assert.equal(s.config.micMode, 'request');
  assert.equal(s.seats.length, 9);
  assert.equal(s.seats[0]!.index, 0);
  assert.ok(isIdle(s));
  assert.equal(s.revision, 1);
});

test('申请麦：听众不能直接坐麦位，只能举手', () => {
  const s = createStage('r1', T0);
  assert.equal(code(applyCommand(s, a, { type: 'take_seat', seat: 1 }, T0)), 'FORBIDDEN');
  const s2 = run(s, a, { type: 'raise_hand' });
  assert.deepEqual(s2.queue.map(q => q.userId), ['a']);
  assert.equal(s2.revision, 2);
});

test('重复举手幂等，不加 revision', () => {
  let s = run(createStage('r1', T0), a, { type: 'raise_hand' });
  const r = applyCommand(s, a, { type: 'raise_hand' }, T0);
  assert.ok(r.ok && !r.changed);
  s = ok(r);
  assert.equal(s.queue.length, 1);
  assert.equal(s.revision, 2);
});

test('同意 ≠ 上麦：必须本人接受邀请，接受后上麦且默认闭麦，并下发发布权限', () => {
  let s = run(createStage('r1', T0), a, { type: 'raise_hand' });
  s = run(s, host, { type: 'approve', userId: 'a' });
  assert.equal(canPublish(s, 'a'), false, '同意之后、接受之前还不能说话');
  assert.equal(s.queue.length, 0);
  assert.equal(s.invites.length, 1);
  const r = applyCommand(s, a, { type: 'accept_invite' }, T0 + 1000);
  s = ok(r);
  assert.ok(canPublish(s, 'a'));
  assert.equal(seatOf(s, 'a')!.muted, true, '上麦默认闭麦');
  assert.deepEqual(r.ok && r.effects, [{ kind: 'grantPublish', userId: 'a' }]);
});

test('听众不能发主持命令', () => {
  const s = run(createStage('r1', T0), b, { type: 'raise_hand' });
  const cmds: StageCommand[] = [
    { type: 'approve', userId: 'b' }, { type: 'deny', userId: 'b' }, { type: 'invite', userId: 'b' },
    { type: 'next_speaker' }, { type: 'remove_from_stage', userId: 'b' }, { type: 'mute_all' },
    { type: 'lock_seat', seat: 1 }, { type: 'set_config', micMode: 'free' },
    { type: 'start_timer', label: '安静', seconds: 60 }, { type: 'stop_timer' },
    { type: 'remove_from_room', userId: 'b' }, { type: 'cancel_invite', userId: 'b' },
  ];
  for (const cmd of cmds) {
    const r = applyCommand(s, a, cmd, T0);
    assert.equal(code(r), 'FORBIDDEN', cmd.type);
  }
});

test('主持位只有主持能坐；主持在任何模式都能坐发言位', () => {
  const s = createStage('r1', T0);
  assert.equal(code(applyCommand(s, a, { type: 'take_seat', seat: 0 }, T0)), 'FORBIDDEN');
  let s2 = run(s, host, { type: 'take_seat', seat: 0 });
  assert.equal(s2.seats[0]!.userId, 'host');
  s2 = run(s2, mod, { type: 'take_seat', seat: 3 });
  assert.equal(seatOf(s2, 'mod')!.index, 3);
});

test('主持能闭别人的麦，不能替别人开麦；本人可以自己开', () => {
  let s = bringUp(createStage('r1', T0), a);
  s = run(s, a, { type: 'set_muted', muted: false });
  assert.equal(seatOf(s, 'a')!.muted, false);
  const r = applyCommand(s, host, { type: 'set_muted', userId: 'a', muted: true }, T0);
  s = ok(r);
  assert.equal(seatOf(s, 'a')!.muted, true);
  assert.deepEqual(r.ok && r.effects, [{ kind: 'muteTrack', userId: 'a' }]);
  assert.equal(code(applyCommand(s, host, { type: 'set_muted', userId: 'a', muted: false }, T0)), 'FORBIDDEN');
  assert.equal(code(applyCommand(s, b, { type: 'set_muted', userId: 'a', muted: true }, T0)), 'FORBIDDEN');
  s = run(s, a, { type: 'set_muted', muted: false });
  assert.equal(seatOf(s, 'a')!.muted, false);
});

test('不在麦上不能开麦', () => {
  const s = createStage('r1', T0);
  assert.equal(code(applyCommand(s, a, { type: 'set_muted', muted: false }, T0)), 'NOT_FOUND');
});

test('全员闭麦：除主持自己外全部闭麦，各发一条服务端静音', () => {
  let s = bringUp(createStage('r1', T0), a);
  s = bringUp(s, b);
  s = run(s, a, { type: 'set_muted', muted: false });
  s = run(s, b, { type: 'set_muted', muted: false });
  s = run(s, host, { type: 'take_seat', seat: 0 });
  s = run(s, host, { type: 'set_muted', muted: false });
  const r = applyCommand(s, host, { type: 'mute_all' }, T0);
  s = ok(r);
  assert.equal(seatOf(s, 'a')!.muted, true);
  assert.equal(seatOf(s, 'b')!.muted, true);
  assert.equal(seatOf(s, 'host')!.muted, false, '主持自己不受影响');
  assert.deepEqual(r.ok && r.effects.map(e => e.userId).sort(), ['a', 'b']);
});

test('下麦收回发布权限；被请下麦同样收回', () => {
  let s = bringUp(createStage('r1', T0), a);
  let r = applyCommand(s, a, { type: 'leave_seat' }, T0);
  s = ok(r);
  assert.equal(canPublish(s, 'a'), false);
  assert.deepEqual(r.ok && r.effects, [{ kind: 'revokePublish', userId: 'a' }]);
  s = bringUp(s, b);
  r = applyCommand(s, mod, { type: 'remove_from_stage', userId: 'b' }, T0);
  s = ok(r);
  assert.equal(canPublish(s, 'b'), false);
  assert.deepEqual(r.ok && r.effects, [{ kind: 'revokePublish', userId: 'b' }]);
});

test('邀请 30 秒过期；过期后接受失败，sweep 会清掉', () => {
  let s = run(createStage('r1', T0), host, { type: 'invite', userId: 'a' });
  const late = T0 + STAGE_LIMITS.inviteTtlMs + 1;
  assert.equal(code(applyCommand(s, a, { type: 'accept_invite' }, late)), 'NOT_FOUND');
  const r = sweep(s, late, null);
  s = ok(r);
  assert.equal(s.invites.length, 0);
  assert.ok(r.ok && r.changed);
});

test('婉拒邀请：回到台下，不在排队里', () => {
  let s = run(createStage('r1', T0), a, { type: 'raise_hand' });
  s = run(s, host, { type: 'approve', userId: 'a' });
  s = run(s, a, { type: 'decline_invite' });
  assert.equal(s.invites.length, 0);
  assert.equal(s.queue.length, 0);
  assert.equal(canPublish(s, 'a'), false);
});

test('自由麦：听众可直接坐空位；坐过的位置别人不能再坐；锁住的位置谁都不能坐', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'free' });
  s = run(s, a, { type: 'take_seat', seat: 2 });
  assert.equal(seatOf(s, 'a')!.index, 2);
  assert.equal(code(applyCommand(s, b, { type: 'take_seat', seat: 2 }, T0)), 'SEAT_TAKEN');
  s = run(s, host, { type: 'lock_seat', seat: 3 });
  assert.equal(code(applyCommand(s, b, { type: 'take_seat', seat: 3 }, T0)), 'SEAT_LOCKED');
});

test('一个人只占一个麦位：换位不重复授权、旧位清空', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'free' });
  s = run(s, a, { type: 'take_seat', seat: 1 });
  const r = applyCommand(s, a, { type: 'take_seat', seat: 4 }, T0);
  s = ok(r);
  assert.equal(s.seats[1]!.userId, null);
  assert.equal(s.seats[4]!.userId, 'a');
  assert.deepEqual(r.ok && r.effects, []);
});

test('锁住有人的麦位：先请下麦再锁；主持位不能锁', () => {
  let s = bringUp(createStage('r1', T0), a);
  const idx = seatOf(s, 'a')!.index;
  const r = applyCommand(s, host, { type: 'lock_seat', seat: idx }, T0);
  s = ok(r);
  assert.equal(s.seats[idx]!.locked, true);
  assert.equal(canPublish(s, 'a'), false);
  assert.equal(code(applyCommand(s, host, { type: 'lock_seat', seat: 0 }, T0)), 'BAD_REQUEST');
});

test('麦位满了：邀请失败 STAGE_FULL，举手的人继续排队', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', seatCount: 1 });
  s = bringUp(s, a);
  s = run(s, b, { type: 'raise_hand' });
  assert.equal(code(applyCommand(s, host, { type: 'approve', userId: 'b' }, T0)), 'STAGE_FULL');
  assert.deepEqual(s.queue.map(q => q.userId), ['b']);
});

test('仅邀请模式：不能举手；切过去时收起所有举手', () => {
  let s = run(createStage('r1', T0), a, { type: 'raise_hand' });
  s = run(s, host, { type: 'set_config', micMode: 'invite' });
  assert.equal(s.queue.length, 0);
  assert.equal(code(applyCommand(s, b, { type: 'raise_hand' }, T0)), 'HANDS_CLOSED');
  s = run(s, host, { type: 'invite', userId: 'b' });
  s = run(s, b, { type: 'accept_invite' });
  assert.ok(canPublish(s, 'b'));
});

test('减少麦位数：多出来的位置上的人下麦', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'free' });
  s = run(s, a, { type: 'take_seat', seat: 8 });
  const r = applyCommand(s, host, { type: 'set_config', seatCount: 4 }, T0);
  s = ok(r);
  assert.equal(s.seats.length, 5);
  assert.equal(canPublish(s, 'a'), false);
  assert.deepEqual(r.ok && r.effects, [{ kind: 'revokePublish', userId: 'a' }]);
  assert.equal(code(applyCommand(s, host, { type: 'set_config', seatCount: 9 }, T0)), 'BAD_REQUEST');
  assert.equal(code(applyCommand(s, host, { type: 'set_config', speakSeconds: 10 }, T0)), 'BAD_REQUEST');
});

test('排麦：上麦即为此人计时；「下一位」请当前发言人下麦并邀请队首到同一个位置', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'queue', speakSeconds: 180 });
  s = run(s, a, { type: 'raise_hand' });
  s = run(s, b, { type: 'raise_hand' });
  s = run(s, c, { type: 'raise_hand' });
  s = run(s, host, { type: 'approve', userId: 'a' });
  s = run(s, a, { type: 'accept_invite' });
  assert.equal(s.timer?.userId, 'a');
  assert.equal(s.timer?.durationSec, 180);
  const aSeat = seatOf(s, 'a')!.index;
  const r = applyCommand(s, host, { type: 'next_speaker' }, T0 + 5000);
  s = ok(r);
  assert.equal(canPublish(s, 'a'), false);
  assert.equal(s.timer, null);
  assert.deepEqual(s.invites.map(i => [i.userId, i.seat]), [['b', aSeat]]);
  assert.deepEqual(s.queue.map(q => q.userId), ['c']);
  s = run(s, b, { type: 'accept_invite' }, T0 + 6000);
  assert.equal(seatOf(s, 'b')!.index, aSeat);
  assert.equal(s.timer?.userId, 'b');
});

test('排麦自动换人：计时到点再过 30 秒，sweep 自动请下一位', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'queue', speakSeconds: 60 });
  s = bringUp(s, a);
  s = run(s, b, { type: 'raise_hand' });
  const beforeGrace = T0 + 60_000 + STAGE_LIMITS.autoAdvanceGraceMs - 1;
  let r = sweep(s, beforeGrace, null);
  assert.ok(r.ok && !r.changed, '宽限期内不动');
  r = sweep(s, beforeGrace + 2, null);
  s = ok(r);
  assert.equal(canPublish(s, 'a'), false);
  assert.deepEqual(s.invites.map(i => i.userId), ['b']);
});

test('离线自动下麦、移出排队与邀请', () => {
  let s = bringUp(createStage('r1', T0), a);
  s = run(s, b, { type: 'raise_hand' });
  s = run(s, host, { type: 'invite', userId: 'c' });
  const r = sweep(s, T0 + 1000, new Set(['host']));
  s = ok(r);
  assert.equal(canPublish(s, 'a'), false);
  assert.equal(s.queue.length, 0);
  assert.equal(s.invites.length, 0);
  assert.deepEqual(r.ok && r.effects, [{ kind: 'revokePublish', userId: 'a' }]);
});

test('移出本场：下麦、断开、之后任何命令都 REMOVED，也不能再被邀请', () => {
  let s = bringUp(createStage('r1', T0), a);
  const r = applyCommand(s, host, { type: 'remove_from_room', userId: 'a' }, T0);
  s = ok(r);
  assert.deepEqual(r.ok && r.effects, [{ kind: 'revokePublish', userId: 'a' }, { kind: 'disconnect', userId: 'a' }]);
  assert.equal(code(applyCommand(s, a, { type: 'raise_hand' }, T0)), 'REMOVED');
  assert.equal(code(applyCommand(s, host, { type: 'invite', userId: 'a' }, T0)), 'REMOVED');
  assert.equal(code(applyCommand(s, host, { type: 'remove_from_room', userId: 'host' }, T0)), 'BAD_REQUEST');
});

test('revision 冲突：带了旧 expectedRevision 的命令被拒绝，状态不变', () => {
  const s0 = createStage('r1', T0);
  const s1 = run(s0, a, { type: 'raise_hand' });
  const r = applyCommand(s1, host, { type: 'set_config', micMode: 'free' }, T0, { expectedRevision: s0.revision });
  assert.equal(code(r), 'CONFLICT');
  assert.equal(s1.config.micMode, 'request');
});

test('失败的命令不改原状态（深拷贝）', () => {
  const s = bringUp(createStage('r1', T0), a);
  const snapshot = JSON.stringify(s);
  applyCommand(s, b, { type: 'take_seat', seat: seatOf(s, 'a')!.index }, T0);
  applyCommand(s, host, { type: 'set_config', seatCount: 99 }, T0);
  applyCommand(s, host, { type: 'lock_seat', seat: seatOf(s, 'a')!.index }, T0); // 成功，但返回的是新对象
  assert.equal(JSON.stringify(s), snapshot);
});

test('共同计时：只有主持能开；名称与时长有边界', () => {
  let s = createStage('r1', T0);
  assert.equal(code(applyCommand(s, host, { type: 'start_timer', label: '', seconds: 60 }, T0)), 'BAD_REQUEST');
  assert.equal(code(applyCommand(s, host, { type: 'start_timer', label: '安静', seconds: 1 }, T0)), 'BAD_REQUEST');
  s = run(s, host, { type: 'start_timer', label: '安静祷告', seconds: 600 });
  assert.deepEqual(s.timer, { label: '安静祷告', startedAt: T0, durationSec: 600, userId: null });
  s = run(s, host, { type: 'stop_timer' });
  assert.equal(s.timer, null);
});

test('currentSpeaker：计时对象优先，否则坐得最早的发言人', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'free' });
  s = run(s, b, { type: 'take_seat', seat: 2 }, T0 + 10);
  s = run(s, a, { type: 'take_seat', seat: 1 }, T0 + 20);
  assert.equal(currentSpeaker(s)?.userId, 'b');
  s = run(s, host, { type: 'start_timer', label: '分享', seconds: 60, userId: 'a' });
  assert.equal(currentSpeaker(s)?.userId, 'a');
});

test('未知命令 BAD_REQUEST', () => {
  const r = applyCommand(createStage('r1', T0), a, { type: 'nope' } as unknown as StageCommand, T0);
  assert.equal(code(r), 'BAD_REQUEST');
});

// ── V-08 接力不断档：排麦时台上没人发言、也没有待接受的邀请，sweep 自动邀请队首 ──

test('V-08 接力：发言人自己下麦后，排在后面的人自动收到邀请（不用等主持点下一位）', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'queue', speakSeconds: 180 });
  s = bringUp(s, a);
  s = run(s, b, { type: 'raise_hand' });
  s = run(s, c, { type: 'raise_hand' });
  s = run(s, a, { type: 'leave_seat' }, T0 + 60_000);
  s = ok(sweep(s, T0 + 61_000, null));
  assert.deepEqual(s.invites.map(i => i.userId), ['b']);
  assert.deepEqual(s.queue.map(q => q.userId), ['c']);
});

test('V-08 接力：被轮到的人 30 秒没接受（或婉拒），自动轮到下一位', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'queue', speakSeconds: 180 });
  s = run(s, b, { type: 'raise_hand' });
  s = run(s, c, { type: 'raise_hand' });
  s = run(s, d, { type: 'raise_hand' });
  s = ok(sweep(s, T0 + 1_000, null));
  assert.deepEqual(s.invites.map(i => i.userId), ['b'], '队首先被邀请');
  s = ok(sweep(s, T0 + 1_000 + STAGE_LIMITS.inviteTtlMs + 1, null));
  assert.deepEqual(s.invites.map(i => i.userId), ['c'], 'b 没接受 → 轮到 c');
  s = run(s, c, { type: 'decline_invite' }, T0 + 40_000);
  s = ok(sweep(s, T0 + 41_000, null));
  assert.deepEqual(s.invites.map(i => i.userId), ['d'], 'c 婉拒 → 轮到 d');
});

test('V-08 接力：台上有人在发言、或已有人被邀请时不再多邀请；不是排麦不自动邀请', () => {
  let s = run(createStage('r1', T0), host, { type: 'set_config', micMode: 'queue', speakSeconds: 180 });
  s = bringUp(s, a);
  s = run(s, b, { type: 'raise_hand' });
  let r = sweep(s, T0 + 1_000, null);
  assert.ok(r.ok && !r.changed, '有人在发言：不动');

  let q = run(createStage('r2', T0), b, { type: 'raise_hand' });
  r = sweep(q, T0 + 1_000, null);
  assert.ok(r.ok && !r.changed, '申请麦：举手要等主持同意');
  q = run(createStage('r3', T0), host, { type: 'set_config', micMode: 'queue' });
  q = run(q, host, { type: 'take_seat', seat: 0 });
  q = run(q, b, { type: 'raise_hand' });
  q = ok(sweep(q, T0 + 1_000, null));
  assert.deepEqual(q.invites.map(i => i.userId), ['b'], '主持坐在主持位不算「台上有人发言」');
  r = sweep(q, T0 + 2_000, null);
  assert.ok(r.ok && !r.changed, '已有待接受的邀请：不重复邀请');
});
