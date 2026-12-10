import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房第 2 期 · 进房被拒要当面说清楚。
 *
 *   服务器 403 BANNED_FROM_ROOM（被主持拉黑）/ REMOVED_FROM_SESSION（本场被移出）
 *   → 原来和网络失败一样回 null：人进了房间，什么都用不了，也不知道为什么。
 *   → 现在：说清楚原因（有期限的写到哪天），给「回到大厅」；不再心跳、轮询。
 *   其余失败照旧回 null。
 */

const auth = vi.hoisted(() => ({ fetchAuthed: vi.fn() }));
vi.mock('../../../services/authService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/authService')>('../../../services/authService');
  return { ...actual, fetchAuthed: (...a: unknown[]) => auth.fetchAuthed(...a) };
});

const presence = vi.hoisted(() => ({
  joinRoom: vi.fn(), sendHeartbeat: vi.fn(async () => ({ ok: true })), fetchPresence: vi.fn(async () => ({ presence: [], onlineCount: 0 })),
  leaveRoom: vi.fn(), clearPresence: vi.fn(async () => ({ ok: true })),
}));
vi.mock('../../../services/roomPresenceService', () => ({
  ...presence, isRoomBackendConfigured: () => true, HEARTBEAT_MS: 1_000_000, PRESENCE_POLL_MS: 1_000_000,
}));

const prayer = vi.hoisted(() => ({
  joinRoom: vi.fn((..._a: unknown[]): unknown => null),
  sendHeartbeat: vi.fn(async (..._a: unknown[]) => ({ ok: true })),
  fetchPrayerRoom: vi.fn(async (..._a: unknown[]) => null),
}));
vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>('../../../services/prayerRoomService');
  return {
    ...actual, isPrayerBackendConfigured: () => true,
    joinRoom: (...a: unknown[]) => prayer.joinRoom(...a), sendHeartbeat: (...a: unknown[]) => prayer.sendHeartbeat(...a),
    fetchPrayerRoom: (...a: unknown[]) => prayer.fetchPrayerRoom(...a),
    leaveRoom: async () => ({ ok: true }), leavePresence: async () => ({ ok: true }),
  };
});

import { joinRefusalOf, joinRefusalText, postJoin } from '../../../services/roomJoin';
import { useRoomPresence, type RoomPresence } from '../../../components/VoiceRoom/useRoomPresence';
import PrayerRoomPanel from '../../../components/VoiceRoom/PrayerRoomPanel';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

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
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('进房接口', () => {
  it('★ 被拉黑 / 本场被移出 → 带原因回来；别的失败仍是 null；成功照旧', async () => {
    auth.fetchAuthed.mockResolvedValueOnce(json(403, { error: 'BANNED_FROM_ROOM', until: 1_765_000_000_000 }));
    expect(await postJoin('http://api', 'r1')).toEqual({ ok: false, refusal: { kind: 'banned', until: 1_765_000_000_000 } });
    auth.fetchAuthed.mockResolvedValueOnce(json(403, { error: 'REMOVED_FROM_SESSION' }));
    expect(await postJoin('http://api', 'r1')).toEqual({ ok: false, refusal: { kind: 'removed' } });
    auth.fetchAuthed.mockResolvedValueOnce(json(403, { error: 'Forbidden' }));
    expect(await postJoin('http://api', 'r1')).toBeNull();
    auth.fetchAuthed.mockResolvedValueOnce(json(401, { error: 'Wrong password.' }));
    expect(await postJoin('http://api', 'r1', 'pw')).toBeNull();
    auth.fetchAuthed.mockRejectedValueOnce(new TypeError('offline'));
    expect(await postJoin('http://api', 'r1')).toBeNull();
    auth.fetchAuthed.mockResolvedValueOnce(json(200, { ok: true, roomId: 'r1', memberCount: 3 }));
    expect(await postJoin('http://api', 'r1', 'pw')).toEqual({ ok: true, roomId: 'r1', memberCount: 3 });
    expect(JSON.parse(auth.fetchAuthed.mock.calls.at(-1)![1].body)).toEqual({ password: 'pw' });
  });

  it('文案：一直拉黑 / 到哪天 / 本场移出', () => {
    expect(joinRefusalText({ kind: 'banned', until: null })).toBe('你已被这个房间的主持拉黑，暂时不能进入。');
    expect(joinRefusalText({ kind: 'banned', until: new Date(2026, 11, 17, 9).getTime() })).toBe('你已被这个房间的主持拉黑，12 月 17 日之前不能进入。');
    expect(joinRefusalText({ kind: 'removed' })).toBe('你已被主持移出本场聚会，这一场结束前不能再进入。');
    expect(joinRefusalOf({ error: 'BANNED_FROM_ROOM', until: 'x' })).toEqual({ kind: 'banned', until: null });
    expect(joinRefusalOf(null)).toBeNull();
  });
});

describe('语音房外壳', () => {
  it('★ 进房被拒：拿到原因，不心跳、不轮询', async () => {
    presence.joinRoom.mockResolvedValue({ ok: false, refusal: { kind: 'removed' } });
    let p: RoomPresence | null = null;
    const Probe = () => { p = useRoomPresence('r1', 'me'); return null; };
    await render(<Probe />);
    expect(p!.refusal).toEqual({ kind: 'removed' });
    expect(presence.sendHeartbeat).not.toHaveBeenCalled();
    expect(presence.fetchPresence).not.toHaveBeenCalled();
  });

  it('正常进房：没有拒绝原因', async () => {
    presence.joinRoom.mockResolvedValue({ ok: true });
    let p: RoomPresence | null = null;
    const Probe = () => { p = useRoomPresence('r1', 'me'); return null; };
    await render(<Probe />);
    expect(p!.refusal).toBeNull();
    expect(presence.sendHeartbeat).toHaveBeenCalled();
  });
});

describe('祷告室', () => {
  it('★ 被拉黑：页面上说清楚，给「回到大厅」；不心跳', async () => {
    prayer.joinRoom.mockResolvedValue({ ok: false, refusal: { kind: 'banned', until: null } });
    const onBack = vi.fn();
    await render(<PrayerRoomPanel roomId="prayer_room" meId="u1" meName="我" meAvatar="" fontSize={16} showToast={() => {}} onBack={onBack} />);
    const alert = document.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('你已被这个房间的主持拉黑，暂时不能进入。');
    const back = [...alert!.querySelectorAll('button')].find(b => b.textContent === '回到大厅')!;
    await act(async () => { back.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onBack).toHaveBeenCalled();
    expect(prayer.sendHeartbeat).not.toHaveBeenCalled();
  });
});
