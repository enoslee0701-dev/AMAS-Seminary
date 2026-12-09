/**
 * 语音房 2.0 · Stage 副作用 → LiveKit RoomService（V-04）。
 * 用记录调用的替身代替真实 LiveKit；真机联调在部署后（BLOCKED V-DEC2）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TrackSource, TrackType } from 'livekit-server-sdk';
import { applyEffect, createLiveKitEffectSink, type LiveKitRoomApi } from '../stage/livekitSync.js';
import { StageStore } from '../stage/store.js';

type Call = [string, ...unknown[]];

function fakeApi(opts: { missing?: Set<string>; tracks?: { sid: string; type: TrackType; muted: boolean }[]; fail?: boolean } = {}) {
  const calls: Call[] = [];
  const guard = (id: string) => {
    if (opts.fail) throw new Error('boom');
    if (opts.missing?.has(id)) throw new Error('participant not found');
  };
  const api = {
    async updateParticipant(room: string, id: string, o: unknown) { guard(id); calls.push(['update', room, id, o]); return {} as never; },
    async mutePublishedTrack(room: string, id: string, sid: string, muted: boolean) { guard(id); calls.push(['mute', room, id, sid, muted]); return {} as never; },
    async removeParticipant(room: string, id: string) { guard(id); calls.push(['remove', room, id]); },
    async getParticipant(room: string, id: string) { guard(id); calls.push(['get', room, id]); return { tracks: opts.tracks ?? [] } as never; },
  } as unknown as LiveKitRoomApi;
  return { api, calls };
}

test('上麦：只许发布麦克风；下麦：不能发布、仍可收听', async () => {
  const { api, calls } = fakeApi();
  await applyEffect(api, 'r1', { kind: 'grantPublish', userId: 'u1' });
  await applyEffect(api, 'r1', { kind: 'revokePublish', userId: 'u1' });
  assert.deepEqual(calls[0], ['update', 'amas_prayer_r1', 'u1', { permission: {
    canPublish: true, canSubscribe: true, canPublishData: false, canPublishSources: [TrackSource.MICROPHONE] } }]);
  assert.deepEqual(calls[1], ['update', 'amas_prayer_r1', 'u1', { permission: {
    canPublish: false, canSubscribe: true, canPublishData: false, canPublishSources: [] } }]);
});

test('主持闭麦：找到此人未静音的音频轨并服务端静音；没有音轨就什么也不做', async () => {
  const withTrack = fakeApi({ tracks: [
    { sid: 'TR_video', type: TrackType.VIDEO, muted: false },
    { sid: 'TR_mic', type: TrackType.AUDIO, muted: false },
  ] });
  await applyEffect(withTrack.api, 'r1', { kind: 'muteTrack', userId: 'u1' });
  assert.deepEqual(withTrack.calls.at(-1), ['mute', 'amas_prayer_r1', 'u1', 'TR_mic', true]);
  const none = fakeApi({ tracks: [] });
  await applyEffect(none.api, 'r1', { kind: 'muteTrack', userId: 'u1' });
  assert.equal(none.calls.filter(c => c[0] === 'mute').length, 0);
});

test('移出本场：断开语音连接', async () => {
  const { api, calls } = fakeApi();
  await applyEffect(api, 'r1', { kind: 'disconnect', userId: 'u9' });
  assert.deepEqual(calls, [['remove', 'amas_prayer_r1', 'u9']]);
});

test('对方没连着语音（not found）是正常情况，不抛错', async () => {
  const { api } = fakeApi({ missing: new Set(['u1']) });
  assert.equal(await applyEffect(api, 'r1', { kind: 'grantPublish', userId: 'u1' }), 'not_connected');
});

test('sink：未配置 LiveKit 时什么也不做；单条失败不影响后面几条', async () => {
  await createLiveKitEffectSink(null)('r1', [{ kind: 'grantPublish', userId: 'u1' }]);
  const { api, calls } = fakeApi({ missing: new Set(['gone']) });
  const failing = fakeApi({ fail: true });
  const warn = console.warn;
  console.warn = () => {};
  try {
    await createLiveKitEffectSink(failing.api)('r1', [{ kind: 'grantPublish', userId: 'x' }]);
    await createLiveKitEffectSink(api)('r1', [
      { kind: 'revokePublish', userId: 'gone' }, { kind: 'grantPublish', userId: 'u2' },
    ]);
  } finally { console.warn = warn; }
  assert.deepEqual(calls.map(c => [c[0], c[2]]), [['update', 'u2']]);
});

test('StageStore：命令生效后把副作用交给 sink；没变化的命令不调用', async () => {
  let t = 1_000;
  const store = new StageStore(() => t);
  const seen: unknown[] = [];
  store.setEffectSink((roomId, effects) => { seen.push([roomId, effects]); });
  store.apply('r1', { userId: 'h', isManager: true }, { type: 'take_seat', seat: 0 });
  store.apply('r1', { userId: 'h', isManager: true }, { type: 'take_seat', seat: 0 });   // 已在位：无变化
  await new Promise(r => setImmediate(r));
  assert.deepEqual(seen, [['r1', [{ kind: 'grantPublish', userId: 'h' }]]]);
  t += 1;
});

test('StageStore.sweepAll：查不到在线名单时不做离线下麦（宁可晚也不误踢）', async () => {
  let t = 1_000;
  const store = new StageStore(() => t);
  store.apply('r1', { userId: 'h', isManager: true }, { type: 'take_seat', seat: 0 });
  await store.sweepAll(async () => null);
  assert.equal(store.get('r1').seats[0]!.userId, 'h');
  await store.sweepAll(async () => new Set());
  assert.equal(store.get('r1').seats[0]!.userId, null);
  t += 1;
});
