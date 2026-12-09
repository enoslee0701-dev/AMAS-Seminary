import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 主题区从 VoiceRoomOverlay 拆出来（设计文档 §11.2「逐步拆薄」）。纯搬家，行为不变：
 * 每个主题出现的面板和原来一样；敬拜室主持才去取「推荐诗歌」的歌词；
 * 讲道 / 宣教主持能用自己在本机写的大纲；宣教分享一定有代祷墙。
 */

const songs = vi.hoisted(() => ({ loadSongs: vi.fn(async () => [{ title: '恩典之路', credit: '', lyrics: '第一段' }, { title: '无词', credit: '', lyrics: '' }]) }));
vi.mock('../../../services/songs', () => ({ loadSongs: () => songs.loadSongs() }));
const svc = vi.hoisted(() => ({
  fetchPrayerRoom: vi.fn(async (..._a: unknown[]) => ({ serverTime: Date.now(), topics: [], shares: [], presence: [], isManager: false, isHost: false })),
}));
vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>('../../../services/prayerRoomService');
  return { ...actual, isPrayerBackendConfigured: () => true, fetchPrayerRoom: (...a: unknown[]) => svc.fetchPrayerRoom(...a) };
});
const scoped = vi.hoisted(() => ({ notes: null as string | null }));
vi.mock('../../../services/scopedLocalStore', async () => {
  const actual = await vi.importActual<typeof import('../../../services/scopedLocalStore')>('../../../services/scopedLocalStore');
  return { ...actual, readScoped: (key: string) => (key.startsWith('amas_sermon_notes_') ? scoped.notes : actual.readScoped(key)) };
});

import ThemePanels from '../../../components/VoiceRoom/themes/ThemePanels';
import type { RoomBoard } from '../../../components/VoiceRoom/board/useRoomBoard';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { RoomType } from '../../../components/VoiceRoom/types';
import type { StageView } from '../../../services/stageService';

const v: StageView = {
  stage: { roomId: 'r', revision: 1, config: { micMode: 'invite', seatCount: 4, speakSeconds: null }, seats: [], queue: [], invites: [], timer: null, serverNow: 0 },
  me: { userId: 'me', isManager: true, seat: null, muted: true, queuePosition: null, invite: null, canPublish: false, removed: false },
};
const stage: RoomStage = { status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}), send: vi.fn(async () => ({ ok: true as const, view: v })) };
const board: RoomBoard = {
  status: 'ready', state: { roomId: 'r', revision: 1, board: null }, busy: false, refresh: vi.fn(async () => {}),
  send: vi.fn(async () => ({ ok: true as const, state: { roomId: 'r', revision: 2, board: null } })),
};

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const render = async (theme: RoomType, o: { isManager?: boolean; onOpenPlaylist?: () => void } = {}) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<ThemePanels theme={theme} roomId="r1" board={board} stage={stage} isManager={o.isManager ?? true} showToast={() => {}}
      sharesReady fontSize={18} onFontSizeChange={() => {}} onOpenPlaylist={o.onOpenPlaylist ?? (() => {})} />);
  });
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
};
const sections = () => [...document.querySelectorAll('section[aria-label]')].map(s => s.getAttribute('aria-label'));
const btn = (label: string) => [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label);
const click = async (el: Element | undefined) => {
  if (!el) throw new Error(`找不到按钮；页面：${document.body.textContent}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  songs.loadSongs.mockClear(); scoped.notes = null;
});

describe('每个主题的主题区（主持视角）', () => {
  it('★ 各主题出现的面板与拆分前一致；祷告、读经、课堂不在这里画', async () => {
    const want: Record<string, string[]> = {
      praise: ['本场歌单', '歌词'],
      preaching: ['讲道提纲'],
      mission: ['讲道提纲', '代祷墙'],
      fellowship: ['话题卡', '分享墙'],
      study: ['查经问题卡', '应用墙'],
      devotion: ['灵修引导'],
      prayer: [], bible: [], classroom: [],
    };
    for (const [theme, labels] of Object.entries(want)) {
      await render(theme as RoomType);
      expect(sections(), theme).toEqual(labels);
      act(() => root!.unmount()); root = null; host?.remove(); host = null;
    }
  });

  it('讲道室还有本机讲道大纲（宣教分享没有）', async () => {
    await render('preaching');
    expect(document.querySelector('[aria-label="讲道大纲"]')).not.toBeNull();
    act(() => root!.unmount()); root = null;
    await render('mission');
    expect(document.querySelector('[aria-label="讲道大纲"]')).toBeNull();
    expect(document.getElementById('mission-wall-warning')).not.toBeNull();
  });
});

describe('敬拜室', () => {
  it('★ 主持才去取「推荐诗歌」；只有带歌词的歌能一键放；「推荐诗歌」入口打开诗歌列表', async () => {
    const open = vi.fn();
    await render('praise', { onOpenPlaylist: open });
    expect(songs.loadSongs).toHaveBeenCalledTimes(1);
    await click(btn('排歌单'));
    expect(btn('+ 恩典之路')).toBeTruthy();
    expect(btn('+ 无词')).toBeFalsy();
    await click(btn('推荐诗歌看歌词、播放录音'));
    expect(open).toHaveBeenCalled();
    act(() => root!.unmount()); root = null;
    songs.loadSongs.mockClear();
    await render('praise', { isManager: false });
    expect(songs.loadSongs).not.toHaveBeenCalled();
  });
});

describe('讲道提纲', () => {
  it('主持在本机写过大纲 → 可以直接放；没写过（或还是默认模板）→ 没有这一项', async () => {
    scoped.notes = '1. 引言\n2. 应用';
    await render('preaching');
    await click(btn('放提纲'));
    expect(btn('我在本机写的大纲')).toBeTruthy();
    act(() => root!.unmount()); root = null;
    scoped.notes = null;
    await render('preaching');
    await click(btn('放提纲'));
    expect(btn('我在本机写的大纲')).toBeFalsy();
  });
});
