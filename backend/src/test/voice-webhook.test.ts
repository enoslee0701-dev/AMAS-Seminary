/**
 * LiveKit 回调：有人语音彻底断线 → 若在麦位上，立即替他下麦（第 2 期，设计文档 §7.4、§9）。
 *
 *   只认 participant_left / participant_connection_aborted；别的事件不动
 *   房间名按 toLiveKitRoomName 反查；查不到、不在麦位上 → 不动
 *   签名：Authorization 里的 JWT 要用同一对 key/secret 签，且含正文 sha256；不对 → 401；没配 LiveKit → 503
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { AccessToken } from 'livekit-server-sdk';
import { StageStore } from '../stage/store.js';
import { applyVoiceWebhook } from '../stage/voiceWebhook.js';
import { toLiveKitRoomName } from '../realtime/liveKitRoomName.js';

const host = { userId: 'host', isManager: true };
const seated = (store: StageStore, roomId: string, userId: string) => {
  store.apply(roomId, host, { type: 'set_config', micMode: 'free' });
  const r = store.apply(roomId, { userId, isManager: false }, { type: 'take_seat', seat: 1 });
  assert.equal(r.ok, true);
};
const left = (roomId: string, identity: string, event = 'participant_left') =>
  ({ event, room: { name: toLiveKitRoomName(roomId) }, participant: { identity } });

describe('事件处理', () => {
  test('★ 在麦位上的人断线 → 立即下麦', () => {
    const store = new StageStore(() => 1000);
    seated(store, 'room_a', 'u1');
    assert.equal(applyVoiceWebhook(store, left('room_a', 'u1')), 'left_seat');
    assert.ok(!store.peek('room_a')!.seats.some(s => s.userId === 'u1'));
  });

  test('连接中断（connection_aborted）同样处理', () => {
    const store = new StageStore(() => 1000);
    seated(store, 'room_b', 'u2');
    assert.equal(applyVoiceWebhook(store, left('room_b', 'u2', 'participant_connection_aborted')), 'left_seat');
  });

  test('不在麦位上、房间没有台上状态、别的事件、缺字段 → 不动', () => {
    const store = new StageStore(() => 1000);
    seated(store, 'room_c', 'u3');
    const before = store.peek('room_c')!.revision;
    assert.equal(applyVoiceWebhook(store, left('room_c', 'someone-else')), 'not_seated');
    assert.equal(applyVoiceWebhook(store, left('no_such_room', 'u3')), 'unknown_room');
    assert.equal(applyVoiceWebhook(store, { ...left('room_c', 'u3'), event: 'participant_joined' }), 'ignored');
    assert.equal(applyVoiceWebhook(store, { event: 'participant_left', room: null, participant: { identity: 'u3' } }), 'ignored');
    assert.equal(store.peek('room_c')!.revision, before);
    assert.ok(store.peek('room_c')!.seats.some(s => s.userId === 'u3'));
  });
});

describe('接口与签名', () => {
  const KEY = 'APIwebhooktest';
  const SECRET = 'webhook-test-secret-must-be-long-enough-0000';
  let server: Server;
  let base = '';
  let stageStore: StageStore;

  before(async () => {
    process.env.LIVEKIT_URL = 'wss://lk.example.test';
    process.env.LIVEKIT_API_KEY = KEY;
    process.env.LIVEKIT_API_SECRET = SECRET;
    const { registerVoiceWebhookRoutes } = await import('../routes/voiceWebhook.js');
    ({ stageStore } = await import('../stage/store.js'));
    const app = express();
    app.use(express.json());
    registerVoiceWebhookRoutes(app);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => { server?.close(); });

  const sign = async (body: string, secret = SECRET) => {
    const at = new AccessToken(KEY, secret);
    at.sha256 = crypto.createHash('sha256').update(body).digest('base64');
    return at.toJwt();
  };
  const send = (body: string, auth?: string) => fetch(`${base}/api/voice/webhook`, {
    method: 'POST', headers: { 'content-type': 'application/webhook+json', ...(auth ? { authorization: auth } : {}) }, body,
  });

  test('★ 签名对 → 处理（在麦位上的人被请下麦）', async () => {
    seated(stageStore, 'room_live', 'u9');
    const body = JSON.stringify(left('room_live', 'u9'));
    const r = await send(body, await sign(body));
    assert.equal(r.status, 200);
    assert.equal((await r.json()).outcome, 'left_seat');
    assert.ok(!stageStore.peek('room_live')!.seats.some(s => s.userId === 'u9'));
  });

  test('★ 没签名、签名用错 secret、正文被改过 → 401，不动台上', async () => {
    seated(stageStore, 'room_live2', 'u8');
    const body = JSON.stringify(left('room_live2', 'u8'));
    assert.equal((await send(body)).status, 401);
    assert.equal((await send(body, await sign(body, 'wrong-secret-wrong-secret-wrong-secret-00'))).status, 401);
    assert.equal((await send(body, await sign(body.replace('u8', 'u7')))).status, 401);
    assert.ok(stageStore.peek('room_live2')!.seats.some(s => s.userId === 'u8'));
  });
});
