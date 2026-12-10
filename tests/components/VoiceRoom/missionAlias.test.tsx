import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 宣教分享房 · 台上化名（V-DEC5，Enos 2026-12-10 按建议定）。设计文档 §5.9。
 *
 *   房主进宣教分享房 → 向服务器声明安全模式；切走 → 关掉；从来没声明过就不发「关掉」
 *   成员：设化名 / 改 / 不用；设置框如实写三条护栏（只在本房、带标记没头像、主持看得到真实账号）
 *   服务器拒绝（如带职分称呼）→ 把服务器的原因说出来，不关框
 */

const svc = vi.hoisted(() => ({ setRoomSafety: vi.fn(), fetchMyAlias: vi.fn(), setMyAlias: vi.fn() }));
vi.mock('../../../services/roomAliasService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/roomAliasService')>('../../../services/roomAliasService');
  return {
    ...actual,
    setRoomSafety: (...a: unknown[]) => svc.setRoomSafety(...a),
    fetchMyAlias: (...a: unknown[]) => svc.fetchMyAlias(...a),
    setMyAlias: (...a: unknown[]) => svc.setMyAlias(...a),
  };
});

import MissionAlias from '../../../components/VoiceRoom/formats/MissionAlias';
import { useDeclareSafety } from '../../../components/VoiceRoom/formats/useDeclareSafety';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
const render = async (el: React.ReactElement) => {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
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
const typeAlias = async (v: string) => {
  const el = document.getElementById('mission-alias') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('房主声明安全模式', () => {
  const Probe: React.FC<{ enabled: boolean; safety: boolean }> = ({ enabled, safety }) => { useDeclareSafety('m1', enabled, safety); return null; };

  it('★ 宣教分享 → 声明；切走 → 关掉；不是房主 / 普通房间 → 什么都不发', async () => {
    await render(<Probe enabled={false} safety />);
    expect(svc.setRoomSafety).not.toHaveBeenCalled();
    await render(<Probe enabled safety={false} />);
    expect(svc.setRoomSafety).not.toHaveBeenCalled();
    await render(<Probe enabled safety />);
    expect(svc.setRoomSafety).toHaveBeenLastCalledWith('m1', true);
    await render(<Probe enabled safety={false} />);
    expect(svc.setRoomSafety).toHaveBeenLastCalledWith('m1', false);
    expect(svc.setRoomSafety).toHaveBeenCalledTimes(2);
  });
});

describe('我的化名', () => {
  it('★ 设化名：设置框写清三条护栏；保存后说大家会看到什么，刷新名单', async () => {
    svc.fetchMyAlias.mockResolvedValue({ ok: true, value: { safety: true, alias: null } });
    svc.setMyAlias.mockResolvedValue({ ok: true, value: '小李' });
    const toast = vi.fn(); const changed = vi.fn();
    await render(<MissionAlias roomId="m1" showToast={toast} onChanged={changed} />);
    expect(text()).toContain('在本房可以用化名发言');
    await click(btn('用化名'));
    expect(text()).toContain('只在这个房间有效');
    expect(text()).toContain('看不到你的头像');
    expect(text()).toContain('主持仍看得到你的真实账号');
    expect(btn('保存化名')!.disabled).toBe(true);
    await typeAlias(' 小李 ');
    await click(btn('保存化名'));
    expect(svc.setMyAlias).toHaveBeenCalledWith('m1', '小李');
    expect(toast).toHaveBeenCalledWith('本房里大家会看到「小李（化名）」');
    expect(changed).toHaveBeenCalled();
    expect(text()).toContain('本房里我叫「小李」（化名）');
  });

  it('服务器拒绝（带职分称呼）：说服务器的原因，框不关', async () => {
    svc.fetchMyAlias.mockResolvedValue({ ok: true, value: { safety: true, alias: null } });
    svc.setMyAlias.mockResolvedValue({ ok: false, message: '化名不能带职分称呼（如牧师、传道、长老）' });
    const toast = vi.fn(); const changed = vi.fn();
    await render(<MissionAlias roomId="m1" showToast={toast} onChanged={changed} />);
    await click(btn('用化名'));
    await typeAlias('李牧师');
    await click(btn('保存化名'));
    expect(toast).toHaveBeenCalledWith('化名不能带职分称呼（如牧师、传道、长老）');
    expect(changed).not.toHaveBeenCalled();
    expect(document.getElementById('mission-alias')).not.toBeNull();
  });

  it('已有化名：可以改，也可以不用', async () => {
    svc.fetchMyAlias.mockResolvedValue({ ok: true, value: { safety: true, alias: '小李' } });
    svc.setMyAlias.mockResolvedValue({ ok: true, value: null });
    const toast = vi.fn();
    await render(<MissionAlias roomId="m1" showToast={toast} onChanged={() => {}} />);
    await click(btn('改化名'));
    expect((document.getElementById('mission-alias') as HTMLInputElement).value).toBe('小李');
    await click(btn('不用化名'));
    expect(svc.setMyAlias).toHaveBeenCalledWith('m1', null);
    expect(toast).toHaveBeenCalledWith('已不用化名');
    expect(text()).toContain('在本房可以用化名发言');
  });
});
