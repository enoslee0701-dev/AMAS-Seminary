import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Users } from 'lucide-react';

/**
 * 大厅按主题筛选、分组（V-19）。设计文档 §6.1：
 *   [全部][祷告][敬拜][读经][讲道][团契]… · ● 正在进行 · ● 公共房间（随时可进）· ● 我建的
 *
 *   筛选条：全部 + 八个主题（宣教分享不列：它从不出现在「正在进行」，也没有公共房间）。
 *   选了主题：「正在进行」按这个主题向服务器要；我建的、公共房间一起筛；什么都没有时如实说。
 */

const dir = vi.hoisted(() => ({ fetchLiveRooms: vi.fn() }));
vi.mock('../../../services/liveDirectoryService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/liveDirectoryService')>('../../../services/liveDirectoryService');
  return { ...actual, fetchLiveRooms: (...a: unknown[]) => dir.fetchLiveRooms(...a) };
});

import RoomsTab, { LOBBY_THEMES } from '../../../components/community/RoomsTab';
import LiveNowSection from '../../../components/community/LiveNowSection';
import { THEME_CONFIGS } from '../../../components/VoiceRoom/constants';
import type { Room, RoomType } from '../../../components/VoiceRoom/types';
import type { LiveRoom } from '../../../services/liveDirectoryService';

const room = (id: string, type: RoomType, o: Partial<Room> = {}): Room =>
  ({ id, type, label: THEME_CONFIGS[type].label, icon: Users, color: 'text-blue-600', bg: 'bg-blue-50', desc: THEME_CONFIGS[type].desc, action: 'voice', ...o });
const ROOMS: Room[] = [
  room('mine', 'study', { label: '周五查经', isCustom: true, hostId: 'me' }),
  room('prayer_room', 'prayer'), room('praise_room', 'praise'), room('bible_reading', 'bible'),
];
const live = (o: Partial<LiveRoom> = {}): LiveRoom => ({
  roomId: 'r1', theme: 'prayer', format: null, title: '周三晚祷告会', notice: null,
  hostName: null, online: 5, onStage: 1, locked: false, isMember: false, startedAt: 1, ...o,
});

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  await settle();
};
const text = () => document.body.textContent || '';
const chip = (label: string) => [...document.querySelectorAll('[aria-label="按主题筛选房间"] button')]
  .find(b => b.textContent === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const sections = () => [...document.querySelectorAll('section[aria-label]')].map(s => s.getAttribute('aria-label'));
const listed = (title: string) => [...document.querySelectorAll(`section[aria-label="${title}"] li`)].map(li => li.textContent);
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  dir.fetchLiveRooms.mockReset();
});

describe('筛选条', () => {
  it('全部 + 八个主题（总表顺序），没有宣教分享；默认「全部」', async () => {
    await render(<RoomsTab rooms={ROOMS} onJoin={() => {}} onCreate={() => {}} />);
    const chips = [...document.querySelectorAll('[aria-label="按主题筛选房间"] button')];
    expect(chips.map(b => b.textContent)).toEqual(['全部', ...LOBBY_THEMES.map(t => THEME_CONFIGS[t].label)]);
    expect(LOBBY_THEMES).toHaveLength(8);
    expect(LOBBY_THEMES).not.toContain('mission');
    expect(chip('全部')!.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('分组与筛选', () => {
  it('★ 「全部」：我建的在上、公共房间在下', async () => {
    await render(<RoomsTab rooms={ROOMS} onJoin={() => {}} onCreate={() => {}} />);
    expect(sections()).toEqual(['我建的', '公共房间（随时可进）']);
    expect(listed('我建的')).toEqual([expect.stringContaining('周五查经')]);
    expect(listed('公共房间（随时可进）')).toHaveLength(3);
  });

  it('★ 选祷告室：只剩祷告室；「正在进行」拿到这个主题；再点「全部」回来', async () => {
    const liveNow = vi.fn((_t: RoomType | null) => null);
    await render(<RoomsTab rooms={ROOMS} onJoin={() => {}} onCreate={() => {}} liveNow={liveNow} />);
    expect(liveNow).toHaveBeenLastCalledWith(null);
    await click(chip(THEME_CONFIGS.prayer.label));
    expect(liveNow).toHaveBeenLastCalledWith('prayer');
    expect(sections()).toEqual(['公共房间（随时可进）']);
    expect(listed('公共房间（随时可进）')).toEqual([expect.stringContaining(THEME_CONFIGS.prayer.label)]);
    expect(chip(THEME_CONFIGS.prayer.label)!.getAttribute('aria-pressed')).toBe('true');
    await click(chip('全部'));
    expect(sections()).toEqual(['我建的', '公共房间（随时可进）']);
  });

  it('选的主题一间都没有：如实说，可以自己开一间', async () => {
    await render(<RoomsTab rooms={ROOMS} onJoin={() => {}} onCreate={() => {}} />);
    await click(chip(THEME_CONFIGS.devotion.label));
    expect(sections()).toEqual([]);
    expect(text()).toContain(`${THEME_CONFIGS.devotion.label}还没有公共房间，可以自己开一间`);
  });

  it('点房间交出那间房', async () => {
    const onJoin = vi.fn();
    await render(<RoomsTab rooms={ROOMS} onJoin={onJoin} onCreate={() => {}} />);
    await click(document.querySelector('section[aria-label="我建的"] li button'));
    expect(onJoin).toHaveBeenCalledWith(expect.objectContaining({ id: 'mine' }));
  });
});

describe('「正在进行」按主题', () => {
  it('★ 按主题向服务器要；换主题重新要；旧结果里别的主题先不显示', async () => {
    let resolveSecond: (v: unknown) => void = () => {};
    dir.fetchLiveRooms
      .mockResolvedValueOnce({ ok: true, value: [live(), live({ roomId: 'r2', theme: 'bible', title: '晚间读经' })] })
      .mockImplementationOnce(() => new Promise(r => { resolveSecond = r; }));
    let setTheme: (t: RoomType | null) => void = () => {};
    const Harness = () => {
      const [t, set] = React.useState<RoomType | null>(null);
      setTheme = set;
      return <LiveNowSection theme={t} onJoin={() => {}} />;
    };
    await render(<Harness />);
    expect(dir.fetchLiveRooms).toHaveBeenLastCalledWith(undefined);
    expect(text()).toContain('周三晚祷告会');
    expect(text()).toContain('晚间读经');
    await act(async () => { setTheme('bible'); });
    await settle();
    expect(dir.fetchLiveRooms).toHaveBeenLastCalledWith('bible');
    expect(text()).not.toContain('周三晚祷告会');
    expect(text()).toContain('晚间读经');
    await act(async () => { resolveSecond({ ok: true, value: [] }); });
    await settle();
    expect(text()).toContain(`现在没有正在进行的${THEME_CONFIGS.bible.label}`);
  });
});
