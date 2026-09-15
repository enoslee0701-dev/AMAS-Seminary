import { describe, it, expect } from 'vitest';
import {
  classifyVoiceError, VOICE_ERROR_TEXT, type VoiceErrorCode,
} from '../../services/voiceTransport/voiceErrors';

/**
 * classifyVoiceError 的输入边界 —— T-013。
 *
 * voiceReleaseGuard.test.ts 只覆盖了五种典型报错。这个函数跑在 transport 的
 * catch 里，拿到的东西不一定是 Error：可能是 undefined、字符串、空 message，
 * 也可能同时命中好几个关键词。这里钉住：
 *
 *   1. 空值 / 原始值 / 空信息 → 一律 VOICE_CONNECT_FAILED，且不抛
 *   2. 非 Error 的字符串照样按内容归类
 *   3. `403` 只认独立的数字，不认 4030 / x403
 *   4. 同时命中多个关键词时的优先级（服务未配 > 无权进房 > 麦克风权限 > 音轨 > 连接）
 *   5. 返回值永远落在 VOICE_ERROR_TEXT 的闭集里
 *
 * 纯函数，不读写任何存储、不发请求。
 */

const CODES = Object.keys(VOICE_ERROR_TEXT) as VoiceErrorCode[];

describe('classifyVoiceError · 空值与原始值', () => {
  const blanks: Array<[string, unknown]> = [
    ['undefined', undefined],
    ['null', null],
    ['空字符串', ''],
    ['0', 0],
    ['false', false],
    ['NaN', Number.NaN],
    ['Symbol', Symbol('voice')],
    ['空对象', {}],
    ['空数组', []],
    ['message 为空的 Error', new Error('')],
  ];

  for (const [label, input] of blanks) {
    it(`☐ ${label} → VOICE_CONNECT_FAILED，不抛`, () => {
      expect(() => classifyVoiceError(input)).not.toThrow();
      expect(classifyVoiceError(input)).toBe('VOICE_CONNECT_FAILED');
    });
  }
});

describe('classifyVoiceError · 非 Error 输入按内容归类', () => {
  it('☐ 字符串与 Error 走同一套规则', () => {
    expect(classifyVoiceError('VOICE_SERVICE_UNAVAILABLE')).toBe('VOICE_SERVICE_UNAVAILABLE');
    expect(classifyVoiceError('VOICE_FORBIDDEN')).toBe('VOICE_TOKEN_DENIED');
    expect(classifyVoiceError('Permission denied')).toBe('VOICE_PERMISSION_DENIED');
    expect(classifyVoiceError('getUserMedia failed')).toBe('VOICE_TRACK_FAILED');
  });

  it('☐ 权限关键词不分大小写', () => {
    expect(classifyVoiceError(new Error('PERMISSION DENIED'))).toBe('VOICE_PERMISSION_DENIED');
    expect(classifyVoiceError(new Error('notallowederror'))).toBe('VOICE_PERMISSION_DENIED');
  });
});

describe('classifyVoiceError · 403 的数字边界', () => {
  it('★ 独立的 403 → VOICE_TOKEN_DENIED', () => {
    expect(classifyVoiceError(new Error('HTTP 403'))).toBe('VOICE_TOKEN_DENIED');
    expect(classifyVoiceError(new Error('status=403'))).toBe('VOICE_TOKEN_DENIED');
    expect(classifyVoiceError('403')).toBe('VOICE_TOKEN_DENIED');
  });

  it('★ 403 只是更长数字或标识符的一部分时不算', () => {
    for (const msg of ['code 4030', 'x403', '1403', 'room_403a']) {
      expect(classifyVoiceError(new Error(msg)), msg).toBe('VOICE_CONNECT_FAILED');
    }
  });
});

describe('classifyVoiceError · 同时命中多个关键词时的优先级', () => {
  const cases: Array<[string, VoiceErrorCode]> = [
    ['VOICE_SERVICE_UNAVAILABLE (HTTP 403)', 'VOICE_SERVICE_UNAVAILABLE'],
    ['VOICE_SERVICE_UNAVAILABLE: permission denied', 'VOICE_SERVICE_UNAVAILABLE'],
    ['VOICE_FORBIDDEN: permission denied', 'VOICE_TOKEN_DENIED'],
    ['403 while creating track', 'VOICE_TOKEN_DENIED'],
    ['track publish failed: permission denied', 'VOICE_PERMISSION_DENIED'],
    ['getUserMedia NotReadableError', 'VOICE_TRACK_FAILED'],
  ];
  for (const [msg, code] of cases) {
    it(`★ "${msg}" → ${code}`, () => {
      expect(classifyVoiceError(new Error(msg))).toBe(code);
    });
  }
});

describe('classifyVoiceError · 返回值闭集', () => {
  it('☐ 任何输入的结果都有对应的用户文案，不新造码', () => {
    const inputs: unknown[] = [
      undefined, null, '', 'x', 403, new Error('socket hang up'), new Error('VOICE_FORBIDDEN'),
      new Error('NotAllowedError'), new Error('NotFoundError'), { message: 'VOICE_FORBIDDEN' },
    ];
    for (const input of inputs) {
      const code = classifyVoiceError(input);
      expect(CODES).toContain(code);
      expect(VOICE_ERROR_TEXT[code]).toBeTruthy();
    }
  });
});

/**
 * C-004 · T-013 探测出的两处问题（当时只记录未修）。
 *
 * 1. `String(err)` 遇到没有原型的对象（`Object.create(null)`）会抛 TypeError ——
 *    这个函数跑在 transport 的 catch 里，自己再抛就把错误处理本身打断了。
 * 2. 只看 `message` 不看 `name`：Firefox 拒绝麦克风时是
 *    `DOMException(name='NotAllowedError', message='The request is not allowed by the user agent…')`，
 *    message 里没有 permission / denied，于是被归成「语音连接失败，可以稍后重试」——
 *    用户重试一百次也没用，该说的是「无法使用麦克风」。
 */
describe('C-004 · 不抛、并认 DOMException.name', () => {
  it('★ 没有原型的对象 → VOICE_CONNECT_FAILED，不抛', () => {
    const bare = Object.create(null);
    expect(() => classifyVoiceError(bare)).not.toThrow();
    expect(classifyVoiceError(bare)).toBe('VOICE_CONNECT_FAILED');
  });

  it('★ Firefox 拒绝麦克风（name=NotAllowedError，message 无关键词）→ VOICE_PERMISSION_DENIED', () => {
    const e = new DOMException(
      'The request is not allowed by the user agent or the platform in the current context.', 'NotAllowedError');
    expect(classifyVoiceError(e)).toBe('VOICE_PERMISSION_DENIED');
  });

  it('★ 找不到 / 读不了麦克风设备（只在 name 里）→ VOICE_TRACK_FAILED', () => {
    expect(classifyVoiceError(new DOMException('Requested device not found', 'NotFoundError'))).toBe('VOICE_TRACK_FAILED');
    expect(classifyVoiceError(new DOMException('Could not start audio source', 'NotReadableError'))).toBe('VOICE_TRACK_FAILED');
  });

  it('☐ 普通 Error / TypeError 的 name 不会误命中任何分类', () => {
    expect(classifyVoiceError(new Error('socket hang up'))).toBe('VOICE_CONNECT_FAILED');
    expect(classifyVoiceError(new TypeError('Failed to fetch'))).toBe('VOICE_CONNECT_FAILED');
  });
});
