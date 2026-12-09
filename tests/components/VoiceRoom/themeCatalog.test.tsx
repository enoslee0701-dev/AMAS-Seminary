import { describe, it, expect, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 主题与聚会形式目录（V-01）。设计文档 §4.4、§4.5。
 *
 *   9 种主题都有名字、图标、底色、说明和至少一种聚会形式；关怀室不在目录里（要等政策）。
 *   每种形式的麦位数 / 发言时长都在服务器 Stage 引擎允许的范围内。
 *   **只开放已接通的形式**：没有能用的形式的主题，开房 / 切换主题时都不出现。
 *   宣教分享在安全模式做完前不开放——V-11b 做完后开放，且一律走安全模式（missionSafety.test.tsx）。
 */

import { THEME_CONFIGS, ROOM_BACKGROUND } from '../../../components/VoiceRoom/constants';
import {
  ROOM_FORMATS, THEME_ORDER, LAYOUT_SEATS, creatableThemes, readyFormats, defaultFormat, findFormat, stageConfigOf,
} from '../../../components/VoiceRoom/themes/catalog';
import { CreateRoomDialog } from '../../../components/community/CommunityDialogs';
import ThemeSwitcherModal from '../../../components/VoiceRoom/modals/ThemeSwitcherModal';
import { needsSafetyMode } from '../../../components/VoiceRoom/formats/missionSafety';
import type { RoomType } from '../../../components/VoiceRoom/types';

const ALL: RoomType[] = ['prayer', 'praise', 'bible', 'study', 'preaching', 'fellowship', 'devotion', 'classroom', 'mission'];
// 与 backend/src/stage/engine.ts 的 STAGE_LIMITS 一致
const LIMITS = { minSeats: 1, maxSeats: 8, minSpeak: 30, maxSpeak: 3600 };
const MODES = ['free', 'request', 'queue', 'invite'];

describe('目录完整', () => {
  it('9 种主题，顺序与设计文档总表一致；关怀室不在目录里', () => {
    expect(THEME_ORDER).toEqual(ALL);
    expect(Object.keys(THEME_CONFIGS).sort()).toEqual([...ALL].sort());
    expect(Object.keys(ROOM_FORMATS).sort()).toEqual([...ALL].sort());
    expect(Object.keys(THEME_CONFIGS)).not.toContain('care');
  });

  it('每个主题都有名字、图标、说明、引导、房间底色', () => {
    for (const t of ALL) {
      const c = THEME_CONFIGS[t];
      expect(c.label, t).toBeTruthy();
      expect(c.icon, t).toBeTruthy();
      expect(c.desc, t).toBeTruthy();
      expect(c.guide.length, t).toBeGreaterThan(0);
      expect(ROOM_BACKGROUND[t], t).toMatch(/^bg-/);
    }
    expect(new Set(ALL.map(t => THEME_CONFIGS[t].label)).size).toBe(ALL.length);
  });

  it('每种聚会形式都合法：id 唯一、属于本主题、麦位与时长在服务器允许的范围内', () => {
    const ids = new Set<string>();
    for (const t of ALL) {
      expect(ROOM_FORMATS[t].length, t).toBeGreaterThan(0);
      for (const f of ROOM_FORMATS[t]) {
        expect(ids.has(f.id), f.id).toBe(false);
        ids.add(f.id);
        expect(f.theme).toBe(t);
        expect(f.id.startsWith(`${t}.`)).toBe(true);
        expect(MODES).toContain(f.micMode);
        expect(f.seatCount).toBe(LAYOUT_SEATS[f.layout]);
        expect(f.seatCount).toBeGreaterThanOrEqual(LIMITS.minSeats);
        expect(f.seatCount).toBeLessThanOrEqual(LIMITS.maxSeats);
        if (f.speakSeconds !== null) {
          expect(f.micMode, `${f.id} 只有排麦才按人计时`).toBe('queue');
          expect(f.speakSeconds).toBeGreaterThanOrEqual(LIMITS.minSpeak);
          expect(f.speakSeconds).toBeLessThanOrEqual(LIMITS.maxSpeak);
        }
        // 没接通的必须写清在等哪一项
        if (!f.ready) expect(f.pending, f.id).toBeTruthy();
        expect(findFormat(f.id)).toBe(f);
      }
    }
    expect(findFormat('nope.x')).toBeNull();
    expect(findFormat(undefined)).toBeNull();
  });

  it('接力祷告：排麦、每人 3 分钟；圆桌交通：自由麦 8 个麦位', () => {
    expect(stageConfigOf(findFormat('prayer.relay')!)).toEqual({ micMode: 'queue', seatCount: 8, speakSeconds: 180 });
    expect(stageConfigOf(findFormat('fellowship.circle')!)).toEqual({ micMode: 'free', seatCount: 8, speakSeconds: null });
  });
});

describe('★ 只开放已接通的形式', () => {
  it('能开房的主题 = 至少有一种已接通的形式；默认形式是第一种已接通的', () => {
    for (const t of ALL) {
      const ready = readyFormats(t);
      expect(creatableThemes().includes(t), t).toBe(ready.length > 0);
      expect(defaultFormat(t)).toBe(ready[0] ?? null);
      for (const f of ready) expect(f.ready).toBe(true);
    }
  });

  it('宣教分享：安全模式做完（V-11b）才开放，且一律走安全模式', () => {
    // V-01 时这里断言「不能开房」，那是等 V-11b 的临时闸；V-11b 起改为：能开，但必须走安全模式。
    expect(creatableThemes()).toContain('mission');
    expect(readyFormats('mission').length).toBeGreaterThan(0);
    expect(needsSafetyMode('mission')).toBe(true);
  });

  it('原有 5 种主题仍然都能开房', () => {
    for (const t of ['prayer', 'praise', 'bible', 'preaching', 'fellowship'] as RoomType[]) {
      expect(creatableThemes()).toContain(t);
    }
  });
});

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null; host = null;
  document.body.innerHTML = '';
});
const labels = () => [...document.body.querySelectorAll('button[aria-pressed]')].map(b => (b.textContent || '').trim());

describe('开房与切换主题只列能开的主题', () => {
  it('开房弹窗：列出能开的主题，没接通的不出现', async () => {
    await render(<CreateRoomDialog onClose={() => {}} onCreate={() => {}} />);
    expect(labels()).toEqual(creatableThemes().map(t => THEME_CONFIGS[t].label));
    for (const t of THEME_ORDER) if (!readyFormats(t).length) expect(labels()).not.toContain(THEME_CONFIGS[t].label);
  });

  it('切换主题：只列能开的主题；当前主题即使暂未开放也留在列表里', async () => {
    await render(<ThemeSwitcherModal current="mission" onPick={() => {}} onClose={() => {}} />);
    expect(labels()).toEqual([...new Set([...creatableThemes(), 'mission'])].map(t => THEME_CONFIGS[t as RoomType].label));
  });
});
