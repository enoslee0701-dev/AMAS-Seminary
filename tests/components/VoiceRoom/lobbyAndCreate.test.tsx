import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 大厅「正在进行」+ 开房三步（V-12）。设计文档 §6.1、§6.2、§7.5。
 *
 *   开房：选主题 → 选聚会形式（只列已接通的；默认第一种）→ 填名称、公告、是否在大厅显示。
 *   房主第一次进房：台上还是新的就按形式设台上；台上动过、已是这个设置、形式不属于当前主题 → 不动。
 *   大厅：只显示服务器给的真数；主持不在线不写主持名；没连服务器整块不显示；失败如实说。
 */

const dir = vi.hoisted(() => ({ fetchLiveRooms: vi.fn() }));
vi.mock('../../../services/liveDirectoryService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/liveDirectoryService')>('../../../services/liveDirectoryService');
  return { ...actual, fetchLiveRooms: (...a: unknown[]) => dir.fetchLiveRooms(...a) };
});

import { CreateRoomDialog } from '../../../components/community/CommunityDialogs';
import LiveNowSection, { liveRoomToRoom } from '../../../components/community/LiveNowSection';
import { openingConfig, readyFormats } from '../../../components/VoiceRoom/themes/catalog';
import { THEME_CONFIGS } from '../../../components/VoiceRoom/constants';
import type { LiveRoom } from '../../../services/liveDirectoryService';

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
const btn = (label: string) => [...document.body.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const pressed = () => [...document.body.querySelectorAll('button[aria-pressed="true"]')].map(b => (b.textContent || '').trim());
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  dir.fetchLiveRooms.mockReset();
});

describe('开房三步', () => {
  it('★ 选主题 → 选形式（只列已接通的，默认第一种，带麦位 / 上麦方式 / 时长）→ 填资料；交出一份完整的草稿', async () => {
    const onCreate = vi.fn();
    await render(<CreateRoomDialog onClose={() => {}} onCreate={onCreate} />);
    expect(text()).toContain('1/3');
    await click(btn(THEME_CONFIGS.prayer.label));
    await click(btn('下一步：选聚会形式'));
    expect(text()).toContain('2/3');
    const shown = [...document.querySelectorAll('button[aria-pressed]')].map(b => b.querySelector('span')!.textContent);
    expect(shown).toEqual(readyFormats('prayer').map(f => f.label));
    expect(pressed()[0]).toContain('同心祷告');
    await click([...document.querySelectorAll('button[aria-pressed]')].find(b => b.textContent!.includes('接力祷告')));
    expect(text()).toContain('8 个麦位 · 排麦 · 每人 3 分钟');
    await click(btn('下一步'));
    expect(text()).toContain('3/3');
    expect(btn('开启')!.disabled).toBe(true);
    await typeInto(document.getElementById('create-room-name') as HTMLInputElement, '  周三晚祷告会 ');
    await typeInto(document.getElementById('create-room-notice') as HTMLTextAreaElement, ' 为宣教士祷告 ');
    await click(btn('开启'));
    expect(onCreate).toHaveBeenCalledWith({ name: '周三晚祷告会', type: 'prayer', format: 'prayer.relay', notice: '为宣教士祷告', listed: true });
  });

  it('可以不在大厅显示；公告不填就不带', async () => {
    const onCreate = vi.fn();
    await render(<CreateRoomDialog onClose={() => {}} onCreate={onCreate} />);
    await click(btn('下一步：选聚会形式'));
    await click(btn('下一步'));
    const box = document.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(box.checked).toBe(true);
    await click(box);
    await typeInto(document.getElementById('create-room-name') as HTMLInputElement, '小组');
    await click(btn('开启'));
    expect(onCreate.mock.calls[0]![0]).toEqual({ name: '小组', type: 'fellowship', format: 'fellowship.circle', listed: false });
  });

  it('换主题时形式回到新主题的默认；「上一步」保留已选', async () => {
    await render(<CreateRoomDialog onClose={() => {}} onCreate={() => {}} />);
    await click(btn(THEME_CONFIGS.praise.label));
    await click(btn('下一步：选聚会形式'));
    await click([...document.querySelectorAll('button[aria-pressed]')].find(b => b.textContent!.includes('点诗分享')));
    await click(btn('上一步'));
    expect(pressed()).toEqual([THEME_CONFIGS.praise.label]);
    await click(btn('下一步：选聚会形式'));
    expect(pressed()[0]).toContain('点诗分享');
    await click(btn('上一步'));
    await click(btn(THEME_CONFIGS.bible.label));
    await click(btn('下一步：选聚会形式'));
    expect(pressed()[0]).toContain(readyFormats('bible')[0]!.label);
  });
});

describe('房主第一次进房：按形式设台上', () => {
  const fresh = { revision: 1, config: { micMode: 'request' as const, seatCount: 8, speakSeconds: null } };
  it('★ 新台上、设置不同 → 发这个形式的设置', () => {
    expect(openingConfig('prayer', 'prayer.relay', fresh)).toEqual({ micMode: 'queue', seatCount: 8, speakSeconds: 180 });
  });
  it('台上动过、已是这个设置、没选形式 → 不动', () => {
    expect(openingConfig('prayer', 'prayer.relay', { ...fresh, revision: 2 })).toBeNull();
    expect(openingConfig('prayer', 'prayer.relay', { revision: 1, config: { micMode: 'queue', seatCount: 8, speakSeconds: 180 } })).toBeNull();
    expect(openingConfig('prayer', undefined, fresh)).toBeNull();
  });
  it('形式不属于当前主题（换过主题）、不存在 → 不动', () => {
    expect(openingConfig('fellowship', 'prayer.relay', fresh)).toBeNull();
    expect(openingConfig('prayer', 'prayer.nope', fresh)).toBeNull();
    // V-12 时这里用「背经接龙（没接通）→ 不动」；V-14 起它已接通，按形式设排麦。目录里已没有没接通的形式。
    expect(openingConfig('bible', 'bible.memory', fresh)).toEqual({ micMode: 'queue', seatCount: 8, speakSeconds: null });
  });
});

const live = (o: Partial<LiveRoom> = {}): LiveRoom => ({
  roomId: 'r1', theme: 'prayer', format: 'prayer.relay', title: '周三晚祷告会', notice: '为宣教士祷告',
  hostName: '王弟兄', online: 12, onStage: 3, locked: false, isMember: false, startedAt: 1, ...o,
});

describe('大厅「正在进行」', () => {
  it('★ 显示标题、主题 · 形式、公告、主持 / 台上 / 在线（服务器真数）；点「进入」交出房间', async () => {
    dir.fetchLiveRooms.mockResolvedValue({ ok: true, value: [live(), live({ roomId: 'r2', title: '读经', theme: 'bible', format: null, notice: null, hostName: null, online: 2, onStage: 0, locked: true })] });
    const onJoin = vi.fn();
    await render(<LiveNowSection onJoin={onJoin} />);
    const items = [...document.querySelectorAll('li')].map(li => li.textContent);
    expect(items[0]).toContain('周三晚祷告会');
    expect(items[0]).toContain('祷告室 · 接力祷告');
    expect(items[0]).toContain('为宣教士祷告');
    expect(items[0]).toContain('主持 王弟兄 · 台上 3 · 在线 12');
    expect(items[1]).toContain('台上 0 · 在线 2');
    expect(items[1]).not.toContain('主持');
    expect(document.querySelectorAll('li')[1]!.querySelector('[aria-label="有密码"]')).not.toBeNull();
    await click(btn('进入读经'));
    expect(onJoin).toHaveBeenCalledWith(expect.objectContaining({ id: 'r2', type: 'bible', label: '读经', locked: true, isCustom: true }));
    expect(onJoin.mock.calls[0]![0]).not.toHaveProperty('password');
  });

  it('没有房间：如实说；加载失败：说失败，不说「没有房间」；没连服务器：整块不显示', async () => {
    dir.fetchLiveRooms.mockResolvedValue({ ok: true, value: [] });
    await render(<LiveNowSection onJoin={() => {}} />);
    expect(text()).toContain('现在没有正在进行的公开房间');
    act(() => root!.unmount()); root = null;

    dir.fetchLiveRooms.mockResolvedValue({ ok: false, code: 'NETWORK', message: '连不上服务器，稍后再试' });
    await render(<LiveNowSection onJoin={() => {}} />);
    expect(text()).toContain('连不上服务器');
    expect(text()).not.toContain('没有正在进行');
    act(() => root!.unmount()); root = null;

    dir.fetchLiveRooms.mockResolvedValue({ ok: false, code: 'NOT_CONFIGURED', message: 'x' });
    await render(<LiveNowSection onJoin={() => {}} />);
    expect(text()).toBe('');
  });

  it('房间卡片 → Room：带形式、公告、是否有密码；不认识的主题不画', () => {
    expect(liveRoomToRoom(live())).toMatchObject({ id: 'r1', type: 'prayer', format: 'prayer.relay', notice: '为宣教士祷告' });
    expect(liveRoomToRoom(live())).not.toHaveProperty('locked');
    expect(liveRoomToRoom(live({ theme: 'care' as never }))).toBeNull();
  });
});
