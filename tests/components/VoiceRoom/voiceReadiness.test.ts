import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 语音房 2.0 · 上线前的两件小事（V-13）。
 *
 *   安卓：上麦要麦克风。WebView 的 getUserMedia 需要 App 先在清单里声明 RECORD_AUDIO
 *        （Capacitor 第一次开麦时才弹系统授权框），WebRTC 还要 MODIFY_AUDIO_SETTINGS。不顺手加别的敏感权限。
 *   房间说明：只写已经接通的。「实时语音尚未开放」已经不对了——语音能不能用看服务器有没有开通；
 *            说明里提到的按钮必须真的存在。
 */

import { THEME_CONFIGS } from '../../../components/VoiceRoom/constants';
import { VARIANT_COPY } from '../../../components/VoiceRoom/board/SlidesPanel';

const ROOT = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('安卓麦克风权限', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const perms = [...manifest.matchAll(/<uses-permission\s+android:name="([^"]+)"/g)].map(m => m[1]);

  it('★ 声明了 RECORD_AUDIO 与 MODIFY_AUDIO_SETTINGS（iOS 那边已有麦克风用途说明）', () => {
    expect(perms).toContain('android.permission.RECORD_AUDIO');
    expect(perms).toContain('android.permission.MODIFY_AUDIO_SETTINGS');
    expect(read('ios/App/App/Info.plist')).toContain('NSMicrophoneUsageDescription');
  });

  it('只多了这两项，没有顺手加别的权限', () => {
    expect([...perms].sort()).toEqual([
      'android.permission.INTERNET',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.RECORD_AUDIO',
    ]);
  });
});

describe('房间说明只写已经接通的', () => {
  const lines = Object.entries(THEME_CONFIGS).flatMap(([t, c]) => c.guide.map(g => [t, g] as const));

  it('★ 不再说「实时语音尚未开放」；提到语音的都说明要看服务器有没有开通', () => {
    for (const [t, g] of lines) expect(g, t).not.toContain('实时语音尚未开放');
    const voiceLines = lines.filter(([, g]) => g.includes('互相听见'));
    expect(voiceLines.length).toBeGreaterThan(0);
    for (const [t, g] of voiceLines) expect(g, t).toContain('服务器有没有开通语音');
  });

  it('不承诺录音（录音政策未定，BLOCKED V-DEC3）：提到录音的只能是「不录 / 挡不住」或诗歌录音播放', () => {
    for (const [t, g] of lines) {
      if (!g.includes('录音')) continue;
      expect(/不录|挡不住|各放各的|没有录音/.test(g), `${t}: ${g}`).toBe(true);
    }
  });

  it('说明里提到的「放…」按钮都真的存在', () => {
    const starts = new Set(Object.values(VARIANT_COPY).map(v => v.start));
    for (const [t, g] of lines) {
      for (const m of g.matchAll(/「(放[^」]+)」/g)) expect(starts.has(m[1]!), `${t}: ${m[1]}`).toBe(true);
    }
  });
});
