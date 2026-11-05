import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * DBR-18 · 前端半边：创建祷告会带稳定的 clientRequestId。
 *
 *   同一份草稿（房间 + 事项 + 标题）重试   同一个 cid → 后端回放原会话，不多出一条
 *   成功之后再建                          新 cid —— 哪怕内容一模一样，也是新的一次
 *   改了草稿                              新 cid
 */

const createMock = vi.hoisted(() => vi.fn());

vi.mock('../../../services/prayerSessionService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerSessionService')>(
    '../../../services/prayerSessionService');
  return {
    ...actual,
    fetchCurrentSession: async () => ({ ok: false }),
    createSession: (...a: unknown[]) => createMock(...a),
  };
});

import { usePrayerSession } from '../../../components/VoiceRoom/usePrayerSession';

type Api = ReturnType<typeof usePrayerSession>;
let api: Api;
const Probe: React.FC<{ roomId: string }> = ({ roomId }) => { api = usePrayerSession(roomId, false); return null; };

let host: HTMLDivElement;
let root: Root;
const mount = async (roomId = 'room-a') => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<Probe roomId={roomId} />); });
};
const items = [{ title: '为教会' }] as never;
const cidOf = (call: number) => createMock.mock.calls[call][3] as string;

beforeEach(() => { createMock.mockReset(); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('DBR-18 创建祷告会的 clientRequestId', () => {
  it('★ 失败后原样重试：同一个 cid', async () => {
    createMock
      .mockResolvedValueOnce({ ok: false, status: 0 })
      .mockResolvedValueOnce({ ok: true, status: 201 });
    await mount();
    await act(async () => { await api.create(items, '晨祷'); });
    await act(async () => { await api.create(items, '晨祷'); });
    expect(cidOf(0)).toBeTruthy();
    expect(cidOf(1)).toBe(cidOf(0));
  });

  it('★ 成功之后再建同样的内容：新的 cid', async () => {
    createMock.mockResolvedValue({ ok: true, status: 201 });
    await mount();
    await act(async () => { await api.create(items, '晨祷'); });
    await act(async () => { await api.create(items, '晨祷'); });
    expect(cidOf(1)).not.toBe(cidOf(0));
  });

  it('改了草稿：新的 cid', async () => {
    createMock.mockResolvedValue({ ok: false, status: 0 });
    await mount();
    await act(async () => { await api.create(items, '晨祷'); });
    await act(async () => { await api.create(items, '晚祷'); });
    expect(cidOf(1)).not.toBe(cidOf(0));
  });
});
