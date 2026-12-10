import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房第 2 期 · 房间资料持久化（成员这一侧）。
 *
 *   成员进房后读主持现在的标题和公告（服务器本场登记的，或存下来的）；每分钟再看一次
 *   没进房 / 是房主 → 不读；读不到（表没建、网络不好）→ null，界面照旧用手里那份
 *   客户端解析：profile: null 是「没有」，形状不对是失败
 */

const svc = vi.hoisted(() => ({ fetchRoomProfile: vi.fn() }));
vi.mock('../../../services/liveDirectoryService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/liveDirectoryService')>('../../../services/liveDirectoryService');
  return { ...actual, fetchRoomProfile: (...a: unknown[]) => svc.fetchRoomProfile(...a) };
});

import { useHostProfile, HOST_PROFILE_POLL_MS } from '../../../components/VoiceRoom/useHostProfile';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
const Probe: React.FC<{ roomId: string; enabled: boolean }> = ({ roomId, enabled }) => {
  const p = useHostProfile(roomId, enabled);
  return <p id="out">{p ? `${p.title}|${p.notice ?? '无公告'}|${p.source}` : '空'}</p>;
};
const render = async (el: React.ReactElement) => {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  await act(async () => { root!.render(el); });
  await settle();
};
const out = () => document.getElementById('out')?.textContent;
const profile = (over: Record<string, unknown> = {}) => ({
  theme: 'bible', format: null, title: '约翰福音查经', notice: '今晚读第 3 章', listed: true, updatedAt: 1, source: 'saved', ...over,
});

beforeEach(() => { vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); });
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useHostProfile', () => {
  it('★ 没进房 / 是房主 → 不读；进房后读到主持现在的标题和公告', async () => {
    svc.fetchRoomProfile.mockResolvedValue({ ok: true, value: { profile: profile() } });
    await render(<Probe roomId="r1" enabled={false} />);
    expect(svc.fetchRoomProfile).not.toHaveBeenCalled();
    expect(out()).toBe('空');
    await render(<Probe roomId="r1" enabled />);
    expect(svc.fetchRoomProfile).toHaveBeenCalledWith('r1');
    expect(out()).toBe('约翰福音查经|今晚读第 3 章|saved');
  });

  it('★ 主持改了公告：下一分钟看到新的', async () => {
    svc.fetchRoomProfile.mockResolvedValueOnce({ ok: true, value: { profile: profile() } });
    svc.fetchRoomProfile.mockResolvedValueOnce({ ok: true, value: { profile: profile({ notice: null, source: 'live' }) } });
    await render(<Probe roomId="r1" enabled />);
    expect(out()).toBe('约翰福音查经|今晚读第 3 章|saved');
    await act(async () => { vi.advanceTimersByTime(HOST_PROFILE_POLL_MS); });
    await settle();
    expect(out()).toBe('约翰福音查经|无公告|live');
  });

  it('读不到 / 没存过 → null（界面用手里那份）；换房间先清掉上一间的', async () => {
    svc.fetchRoomProfile.mockResolvedValueOnce({ ok: true, value: { profile: profile() } });
    await render(<Probe roomId="r1" enabled />);
    expect(out()).toBe('约翰福音查经|今晚读第 3 章|saved');
    svc.fetchRoomProfile.mockResolvedValueOnce({ ok: false, code: 'SERVER', message: 'x' });
    await render(<Probe roomId="r2" enabled />);
    expect(out()).toBe('空');
    svc.fetchRoomProfile.mockResolvedValueOnce({ ok: true, value: { profile: null } });
    await render(<Probe roomId="r3" enabled />);
    expect(out()).toBe('空');
  });
});

describe('fetchRoomProfile 解析', () => {
  const net = { fetchAuthed: vi.fn() };
  const g = globalThis as unknown as { __TEST_VITE_API_BASE_URL?: string };
  const env = () => ((import.meta as unknown as { env: Record<string, string> }).env ??= {});
  const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;
  const load = async () => {
    vi.resetModules();
    vi.doMock('../../../services/authService', () => ({ fetchAuthed: (...a: unknown[]) => net.fetchAuthed(...a) }));
    const m = await vi.importActual<typeof import('../../../services/liveDirectoryService')>('../../../services/liveDirectoryService');
    return m.fetchRoomProfile;
  };
  beforeEach(() => { g.__TEST_VITE_API_BASE_URL = 'https://api.example.test'; env().VITE_API_BASE_URL = 'https://api.example.test'; });
  afterEach(() => { env().VITE_API_BASE_URL = ''; delete g.__TEST_VITE_API_BASE_URL; net.fetchAuthed.mockReset(); vi.doUnmock('../../../services/authService'); });

  it('★ 有资料 → 交出；profile: null → 没有；形状不对 → 失败', async () => {
    const fetchRoomProfile = await load();
    net.fetchAuthed.mockResolvedValueOnce(reply(200, { profile: { theme: 'prayer', format: 'prayer.relay', title: '晚祷', notice: null, listed: false, updatedAt: 9 }, source: 'live' }));
    expect(await fetchRoomProfile('r 1')).toEqual({ ok: true, value: { profile: {
      theme: 'prayer', format: 'prayer.relay', title: '晚祷', notice: null, listed: false, updatedAt: 9, source: 'live',
    } } });
    expect(net.fetchAuthed.mock.calls[0]![0]).toBe('https://api.example.test/api/rooms/r%201/profile');
    net.fetchAuthed.mockResolvedValueOnce(reply(200, { profile: null }));
    expect(await fetchRoomProfile('r1')).toEqual({ ok: true, value: { profile: null } });
    net.fetchAuthed.mockResolvedValueOnce(reply(200, { profile: { nope: 1 } }));
    expect((await fetchRoomProfile('r1')).ok).toBe(false);
    net.fetchAuthed.mockResolvedValueOnce(reply(403, {}));
    expect(await fetchRoomProfile('r1')).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });
});
