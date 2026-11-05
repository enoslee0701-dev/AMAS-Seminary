/**
 * PRAYER_ROOM_BACKLOG B-1 / OPEN_ISSUES #10：语音能力在加入房间时就下发。
 *
 * 判据只有一份（voiceCapability），token 端点、/api/health、join 响应都用它 ——
 * 三处各写一遍迟早漂移（T-029 就是 health 与 token 端点口径不一）。
 *
 * 安全边界：下发的对象**只有** `available` 一个键，不带供应商、URL、配置项有无、原因。
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { voiceCapability } from '../config.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

describe('B-1 voiceCapability', () => {
  test('三项齐全才 available', () => {
    assert.deepEqual(voiceCapability({ url: 'wss://x', apiKey: 'k', apiSecret: 's' }), { available: true });
    for (const missing of ['url', 'apiKey', 'apiSecret'] as const) {
      const lk = { url: 'wss://x', apiKey: 'k', apiSecret: 's', [missing]: '' };
      assert.deepEqual(voiceCapability(lk), { available: false }, `缺 ${missing}`);
    }
  });

  test('只有 available 一个键，不外泄任何配置', () => {
    const cap = voiceCapability({ url: 'wss://secret-host', apiKey: 'k', apiSecret: 's' });
    assert.deepEqual(Object.keys(cap), ['available']);
    assert.ok(!JSON.stringify(cap).includes('secret-host'));
  });

  test('join 响应、token 端点、health 用的是同一个判据', () => {
    const rooms = read('routes/rooms.ts');
    assert.match(rooms, /voiceCapability: voiceCapability\(\)/, 'join 响应要带 voiceCapability');
    const voice = read('routes/voice.ts');
    assert.ok(!/config\.liveKit\.url \|\| !config\.liveKit\.apiKey/.test(voice), 'token 端点不再自己写一份判据');
    assert.match(voice, /voiceCapability\(\)\.available/);
    assert.match(read('routes/health.ts'), /voiceCapability\(\)\.available/);
  });
});
