import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 成长档案同步失败那一行的措辞与重试。
 *
 * 两条硬规矩：不许说「本机丢了」（本机那份一直都在），
 * 不许替服务端断言（连不上 / 5xx 时它可能已经收下了）。
 */

let status: { state: string; reason?: string; retryable?: boolean } = { state: 'idle' };
let listener: ((s: unknown) => void) | null = null;
const retryMock = vi.fn();

vi.mock('../../services/growthSyncService', () => ({
  getGrowthSyncStatus: () => status,
  subscribeGrowthSync: (fn: (s: unknown) => void) => { listener = fn; return () => { listener = null; }; },
  retryGrowthPush: (...a: unknown[]) => retryMock(...a),
}));

import GrowthSyncNotice from '../../components/GrowthSyncNotice';

let host: HTMLDivElement;
let root: Root;
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<GrowthSyncNotice />); });
};
const text = () => host.textContent ?? '';
const retryBtn = () => [...host.querySelectorAll('button')].find(b => /重试同步/.test(b.textContent || ''));

beforeEach(() => { status = { state: 'idle' }; listener = null; retryMock.mockReset(); retryMock.mockResolvedValue(undefined); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('成长档案同步提示', () => {
  it('★ 没失败就什么都不显示', async () => {
    status = { state: 'synced' };
    await mount();
    expect(host.querySelector('[data-testid="growth-sync-notice"]')).toBeNull();
  });

  it('★ 403：说清没同步上去，并且**明说本机记录还在**', async () => {
    status = { state: 'failed', reason: 'forbidden', retryable: true };
    await mount();
    expect(text()).toContain('没有这项操作的权限');
    expect(text()).toContain('这台设备上的记录还在');
    expect(text()).not.toContain('丢失');
  });

  it('★ 连不上：不许断言没同步，只说不确定', async () => {
    status = { state: 'failed', reason: 'network', retryable: true };
    await mount();
    expect(text()).toContain('是否已同步还不确定');
    expect(text()).toContain('记录还在');
  });

  it('★ 给得出重试，点了真的重试', async () => {
    status = { state: 'failed', reason: 'unavailable', retryable: true };
    await mount();
    const b = retryBtn();
    expect(b).not.toBeUndefined();
    await act(async () => { b!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(retryMock).toHaveBeenCalled();
  });

  it('★ 状态变了会跟着更新（订阅生效）', async () => {
    status = { state: 'failed', reason: 'unavailable', retryable: true };
    await mount();
    expect(text()).toContain('数据服务暂时不可用');
    await act(async () => { listener?.({ state: 'synced' }); });
    expect(host.querySelector('[data-testid="growth-sync-notice"]')).toBeNull();
  });

  it('★ 重试按钮热区 44×44', async () => {
    status = { state: 'failed', reason: 'unavailable', retryable: true };
    await mount();
    const b = retryBtn()!;
    expect(parseInt(b.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
  });
});
