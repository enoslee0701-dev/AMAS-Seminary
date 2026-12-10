import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

/**
 * 语音房第 2 期 · 代祷「已蒙应允」/「已归档」（设计文档 §5.1 P1）。
 *
 *   卡片：蒙应允有记号和那句感恩的话；我为它祷告过 → 「一起感恩」提示一次，点过这台设备上不再提示
 *   作者：标已蒙应允（可附一句话，服务器拒绝时说服务器的原因）/ 改回代祷中；作者或主持：归档 / 取消归档
 *   别的成员：没有这些按钮；服务器表还没建：按钮都不出现
 *   代祷墙：已归档的默认收起，「看已归档的 N 条」能展开
 */

const svc = vi.hoisted(() => ({ setShareAnswered: vi.fn(), setShareArchived: vi.fn() }));
vi.mock('../../../services/prayerAnswerService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerAnswerService')>('../../../services/prayerAnswerService');
  return {
    ...actual,
    setShareAnswered: (...a: unknown[]) => svc.setShareAnswered(...a),
    setShareArchived: (...a: unknown[]) => svc.setShareArchived(...a),
  };
});
let wallShares: unknown[] = [];
let wallReady = true;
vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>('../../../services/prayerRoomService');
  return {
    ...actual,
    isPrayerBackendConfigured: () => true,
    joinRoom: async () => ({ ok: true, roomId: 'prayer_room', memberCount: 1 }),
    sendHeartbeat: async () => ({ ok: true }),
    leavePresence: async () => ({ ok: true }),
    fetchPrayerRoom: async () => ({
      serverTime: Date.now(), topics: [], shares: wallShares, presence: [],
      isManager: false, isHost: false, answersReady: wallReady, session: null, sessionHistory: [],
    }),
  };
});

import PrayerShareAnswer from '../../../components/VoiceRoom/PrayerShareAnswer';
import PrayerRoomPanel from '../../../components/VoiceRoom/PrayerRoomPanel';
import { markThanked, thankedShares } from '../../../services/prayerAnswerService';
import type { PrayerShare } from '../../../services/prayerRoomService';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  await settle();
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const share = (over: Partial<PrayerShare> = {}): PrayerShare => ({
  id: 's1', userId: 'u2', isAnonymous: false, isMine: false, text: '求主医治我母亲', createdAt: Date.now(),
  intercessions: 2, didIntercede: false, answeredAt: null, answerNote: null, archived: false, ...over,
});
const props = (over: Partial<React.ComponentProps<typeof PrayerShareAnswer>> = {}) => ({
  roomId: 'r1', share: share(), isManager: false, answersReady: true, thanked: false,
  onThanked: vi.fn(), showToast: vi.fn(), onChanged: vi.fn(), ...over,
});

beforeEach(() => { setScopedIdentity('me-1'); localStorage.clear(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('卡片', () => {
  it('★ 蒙应允：有记号和感恩的话；我为它祷告过 → 「一起感恩」，点了记下、不再提示', async () => {
    const p = props({ share: share({ answeredAt: 1, answerNote: '复查结果很好', didIntercede: true }) });
    await render(<PrayerShareAnswer {...p} />);
    expect(text()).toContain('已蒙应允');
    expect(text()).toContain('复查结果很好');
    expect(text()).toContain('你曾为这件事祷告，现在蒙应允了。');
    await click(btn('一起感恩'));
    expect(thankedShares().has('s1')).toBe(true);
    expect(p.onThanked).toHaveBeenCalled();
    expect(p.showToast).toHaveBeenCalledWith('感谢主！');
  });

  it('点过「一起感恩」/ 没为它祷告过 / 是自己发的 → 不提示', async () => {
    await render(<PrayerShareAnswer {...props({ thanked: true, share: share({ answeredAt: 1, didIntercede: true }) })} />);
    expect(text()).not.toContain('一起感恩');
    act(() => root!.unmount()); root = null;
    await render(<PrayerShareAnswer {...props({ share: share({ answeredAt: 1, didIntercede: false }) })} />);
    expect(text()).not.toContain('一起感恩');
    act(() => root!.unmount()); root = null;
    await render(<PrayerShareAnswer {...props({ share: share({ answeredAt: 1, didIntercede: true, isMine: true }) })} />);
    expect(text()).not.toContain('一起感恩');
  });

  it('★ 作者标已蒙应允，附一句话；服务器拒绝时说服务器的原因，框不关', async () => {
    svc.setShareAnswered.mockResolvedValueOnce({ ok: false, message: '感恩的话里有不合适的词语，请修改' });
    svc.setShareAnswered.mockResolvedValueOnce({ ok: true });
    const p = props({ share: share({ isMine: true }) });
    await render(<PrayerShareAnswer {...p} />);
    await click(btn('已蒙应允'));
    const ta = document.getElementById('answer-note-s1') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, '谢谢大家');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(btn('确定'));
    expect(p.showToast).toHaveBeenLastCalledWith('感恩的话里有不合适的词语，请修改');
    expect(document.getElementById('answer-note-s1')).not.toBeNull();
    await click(btn('确定'));
    expect(svc.setShareAnswered).toHaveBeenLastCalledWith('r1', 's1', true, '谢谢大家');
    expect(p.showToast).toHaveBeenLastCalledWith('已标为蒙应允，感谢主！');
    expect(p.onChanged).toHaveBeenCalledTimes(1);
    expect(document.getElementById('answer-note-s1')).toBeNull();
  });

  it('作者：已蒙应允的能改回；能归档', async () => {
    svc.setShareAnswered.mockResolvedValue({ ok: true });
    svc.setShareArchived.mockResolvedValue({ ok: true });
    const p = props({ share: share({ isMine: true, answeredAt: 1 }) });
    await render(<PrayerShareAnswer {...p} />);
    await click(btn('改回代祷中'));
    expect(svc.setShareAnswered).toHaveBeenCalledWith('r1', 's1', false);
    await click(btn('归档'));
    expect(svc.setShareArchived).toHaveBeenCalledWith('r1', 's1', true);
    expect(p.showToast).toHaveBeenLastCalledWith('已归档，墙上收起来了');
  });

  it('★ 主持：只能归档 / 取消归档，不能替人标蒙应允；别的成员什么都没有', async () => {
    svc.setShareArchived.mockResolvedValue({ ok: true });
    await render(<PrayerShareAnswer {...props({ isManager: true, share: share({ archived: true }) })} />);
    expect(btn('已蒙应允')).toBeUndefined();
    await click(btn('取消归档'));
    expect(svc.setShareArchived).toHaveBeenCalledWith('r1', 's1', false);
    act(() => root!.unmount()); root = null;
    await render(<PrayerShareAnswer {...props()} />);
    expect(btn('已蒙应允')).toBeUndefined();
    expect(btn('归档')).toBeUndefined();
  });

  it('★ 发出超过 90 天自动收起：说明一句，不给「取消归档」', async () => {
    await render(<PrayerShareAnswer {...props({ isManager: true, share: share({ archived: true, autoArchived: true }) })} />);
    expect(text()).toContain('发出超过 90 天，已自动收起。');
    expect(btn('取消归档')).toBeUndefined();
  });

  it('服务器表还没建：按钮都不出现', async () => {
    await render(<PrayerShareAnswer {...props({ answersReady: false, isManager: true, share: share({ isMine: true }) })} />);
    expect(btn('已蒙应允')).toBeUndefined();
    expect(btn('归档')).toBeUndefined();
  });
});

describe('一起感恩记录', () => {
  it('按账号分开记；最多记 200 条', () => {
    for (let i = 0; i < 205; i++) markThanked(`x${i}`);
    expect(thankedShares().size).toBe(200);
    expect(thankedShares().has('x0')).toBe(false);
    expect(thankedShares().has('x204')).toBe(true);
    setScopedIdentity('someone-else');
    expect(thankedShares().size).toBe(0);
  });
});

describe('代祷墙', () => {
  it('★ 已归档的默认收起；「看已归档的 N 条」展开', async () => {
    wallReady = true;
    wallShares = [share({ id: 'a', text: '还在代祷的' }), share({ id: 'b', text: '归档了的', archived: true })];
    await render(<PrayerRoomPanel roomId="prayer_room" meId="u1" meName="我" meAvatar="" fontSize={16} showToast={() => {}} />);
    expect(text()).toContain('还在代祷的');
    expect(text()).not.toContain('归档了的');
    await click(btn('看已归档的 1 条'));
    expect(text()).toContain('归档了的');
    await click(btn('收起已归档的'));
    expect(text()).not.toContain('归档了的');
  });
});
