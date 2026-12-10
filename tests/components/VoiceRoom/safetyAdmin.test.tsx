import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房第 2 期 · 主持看「举报与黑名单」（从「管理台上」进来）。
 *
 *   举报：被举报的人、在哪儿、原因、补充的一句、时间；看不到是谁举报的
 *   黑名单：谁、到哪天；解除后从列表拿掉，并说明「这一场仍不能再进」
 *   服务器表还没建：如实说还没开通
 */

const svc = vi.hoisted(() => ({ fetchReports: vi.fn(), fetchBans: vi.fn(), unbanPerson: vi.fn() }));
vi.mock('../../../services/roomSafetyService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/roomSafetyService')>('../../../services/roomSafetyService');
  return {
    ...actual,
    fetchReports: (...a: unknown[]) => svc.fetchReports(...a),
    fetchBans: (...a: unknown[]) => svc.fetchBans(...a),
    unbanPerson: (...a: unknown[]) => svc.unbanPerson(...a),
  };
});

import SafetyAdminDialog from '../../../components/VoiceRoom/safety/SafetyAdminDialog';
import HostStageSheet from '../../../components/VoiceRoom/stage/HostStageSheet';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { StageView } from '../../../services/stageService';

const people = new Map([['bad', { name: '王某', avatar: null }]]);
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
const btn = (label: string) => [...document.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('举报与黑名单', () => {
  it('★ 列出举报（不含举报人）和黑名单；解除后拿掉并说明这一场仍不能进', async () => {
    svc.fetchReports.mockResolvedValue({ ok: true, value: [
      { id: '1', targetUserId: 'bad', kind: 'chat', reason: 'harassment', detail: '连续骂人', status: 'open', createdAt: new Date(2026, 11, 10, 20, 5).getTime() },
      { id: '2', targetUserId: 'gone', kind: 'voice', reason: 'spam', detail: null, status: 'open', createdAt: 1 },
    ] });
    svc.fetchBans.mockResolvedValue({ ok: true, value: [{ userId: 'bad', until: null, createdAt: 1 }] });
    svc.unbanPerson.mockResolvedValue({ ok: true, value: { stillOutThisSession: true } });
    const toast = vi.fn();
    await render(<SafetyAdminDialog roomId="r1" people={people} showToast={toast} onClose={() => {}} />);
    expect(svc.fetchReports).toHaveBeenCalledWith('r1');
    expect(text()).toContain('举报（2）');
    expect(text()).toContain('王某 · 公屏 · 骚扰、辱骂');
    expect(text()).toContain('连续骂人');
    expect(text()).toContain('12 月 10 日 20:05');
    expect(text()).toContain('不在房间的人 · 语音 · 广告、刷屏');
    expect(text()).toContain('看不到是谁举报的');
    expect(text()).toContain('黑名单（1）');
    expect(text()).toContain('直到解除');
    await click(btn('解除对王某的拉黑'));
    expect(svc.unbanPerson).toHaveBeenCalledWith('r1', 'bad');
    expect(toast).toHaveBeenCalledWith('已解除。对方这一场仍不能再进，下一场可以。');
    expect(text()).toContain('黑名单（0）');
    expect(text()).toContain('没有人被拉黑');
  });

  it('服务器表还没建：如实说', async () => {
    svc.fetchReports.mockResolvedValue({ ok: false, code: 'NOT_READY', message: '举报和拉黑还没开通（服务器的数据表还没建好）' });
    svc.fetchBans.mockResolvedValue({ ok: false, code: 'NOT_READY', message: '举报和拉黑还没开通（服务器的数据表还没建好）' });
    await render(<SafetyAdminDialog roomId="r1" people={people} showToast={() => {}} onClose={() => {}} />);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('举报和拉黑还没开通（服务器的数据表还没建好）');
  });

  it('「管理台上」里有入口，点了换成这一页', async () => {
    svc.fetchReports.mockResolvedValue({ ok: true, value: [] });
    svc.fetchBans.mockResolvedValue({ ok: true, value: [] });
    const v: StageView = {
      stage: { roomId: 'r7', revision: 1, config: { micMode: 'request', seatCount: 4, speakSeconds: null }, seats: [], queue: [], invites: [], timer: null, serverNow: 0 },
      me: { userId: 'me', isManager: true, seat: null, muted: true, queuePosition: null, invite: null, canPublish: false, removed: false },
    };
    const stage: RoomStage = { status: 'ready', view: v, busy: false, skewMs: 0, refresh: vi.fn(async () => {}), send: vi.fn() };
    await render(<HostStageSheet stage={stage} people={people} online={[]} showToast={() => {}} onClose={() => {}} />);
    await click(btn('举报与黑名单'));
    expect(svc.fetchReports).toHaveBeenCalledWith('r7');
    expect(text()).toContain('还没有人举报');
  });
});
