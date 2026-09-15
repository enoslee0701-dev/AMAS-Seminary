import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 历次祷告会列表：空列表与加载失败 —— T-027。
 *
 * `PrayerSessionHistory` 有四种状态：加载中 / 失败 / 空 / 有数据。
 * 空与失败的文案意思完全不同，混了就是替服务端编答复：
 *
 * ```
 * 服务端答复了空列表   「还没有结束过的祷告会」
 * 没取到（网络 / 403） 「没能取到历史记录」—— 不许说「还没有」
 * ```
 *
 * 服务层整块替掉（fetchHistory 由测试控制何时、以何结果返回），不连后端。
 */

const fetchHistoryMock = vi.fn();

vi.mock('../../../services/prayerHistoryService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerHistoryService')>(
    '../../../services/prayerHistoryService');
  return { ...actual, fetchHistory: (...a: unknown[]) => fetchHistoryMock(...a) };
});

import PrayerSessionHistory from '../../../components/VoiceRoom/PrayerSessionHistory';

const EMPTY = '还没有结束过的祷告会';
const FAILED = '没能取到历史记录';
const MORE = '加载更早的祷告会';

const entry = (id: string, title: string) => ({
  id, title, startedAt: 1_000, endedAt: 61_000, durationMs: 60_000,
  visitedItemCount: 2, facilitator: null,
});
const page = (sessions: unknown[], nextBefore: number | null = null) =>
  ({ ok: true, data: { sessions, nextBefore, serverNow: 100_000 } });

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
};
const render = async (roomId = 'prayer_room') => {
  await act(async () => {
    root.render(<PrayerSessionHistory roomId={roomId} onOpenSummary={() => {}} onClose={() => {}} />);
  });
  await settle();
};
const text = () => host.textContent || '';
const items = () => host.querySelectorAll('li').length;

beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('空列表：服务端真答复了没有', () => {
  it('★ 说「还没有结束过的祷告会」，没有列表、没有「加载更早」、不说没取到', async () => {
    fetchHistoryMock.mockResolvedValue(page([]));
    await render();
    expect(text()).toContain(EMPTY);
    expect(text()).not.toContain(FAILED);
    expect(items()).toBe(0);
    expect(text()).not.toContain(MORE);
  });
});

describe('加载失败：没取到', () => {
  it.each([
    ['网络', { ok: false, code: 'NETWORK' }],
    ['无权限（403）', { ok: false, code: 'FORBIDDEN' }],
    ['房间不存在（404）', { ok: false, code: 'NOT_FOUND' }],
  ])('★ %s → 说「没能取到历史记录」，不许说「还没有」', async (_label, result) => {
    fetchHistoryMock.mockResolvedValue(result);
    await render();
    expect(text()).toContain(FAILED);
    expect(text()).not.toContain(EMPTY);
    expect(items()).toBe(0);
  });

  it('★ 200 但答复缺 sessions：当失败处理，不崩、不说「还没有」', async () => {
    fetchHistoryMock.mockResolvedValue({ ok: true, data: { nextBefore: null, serverNow: 1 } });
    await render();
    expect(text()).toContain(FAILED);
    expect(text()).not.toContain(EMPTY);
  });
});

describe('稳定性', () => {
  it('☐ 还在加载时：既不说空，也不说失败', async () => {
    fetchHistoryMock.mockReturnValue(new Promise(() => {}));
    await render();
    expect(text()).not.toContain(EMPTY);
    expect(text()).not.toContain(FAILED);
    expect(host.querySelector('.animate-pulse')).not.toBeNull();
  });

  it('☐ 切换房间后，上一个房间迟到的答复不会覆盖当前房间的空状态', async () => {
    let resolveOld!: (v: unknown) => void;
    fetchHistoryMock
      .mockReturnValueOnce(new Promise(r => { resolveOld = r; }))
      .mockResolvedValueOnce(page([]));
    await render('room_a');
    await render('room_b');
    expect(text()).toContain(EMPTY);

    await act(async () => { resolveOld(page([entry('s1', '上一个房间的祷告会')])); });
    await settle();
    expect(text()).toContain(EMPTY);
    expect(text()).not.toContain('上一个房间的祷告会');
  });

  it('☐ 有数据时正常列出，不出现空或失败文案', async () => {
    fetchHistoryMock.mockResolvedValue(page([entry('s1', '周三晚祷'), entry('s2', '主日祷告')], 500));
    await render();
    expect(items()).toBe(2);
    expect(text()).toContain('周三晚祷');
    expect(text()).toContain(MORE);
    expect(text()).not.toContain(EMPTY);
    expect(text()).not.toContain(FAILED);
  });
});

/**
 * C-005 · 失败之后怎么办。
 *
 * T-027 钉住了「失败不许说成空」，但失败状态本身还有三处不妥：
 *   · 没有重试入口：只能退出再进来
 *   · 403（不是成员）也说「请稍后再试」—— 再试一百次也一样
 *   · 「加载更早的祷告会」失败时什么都不说，按钮恢复原样，像是没点到
 */
describe('C-005 · 失败后的出路', () => {
  /* clearAllMocks 不清 mockResolvedValueOnce 的队列：一条用例中途失败会把剩下的答复串到下一条 */
  beforeEach(() => { fetchHistoryMock.mockReset(); });
  const buttonByText = (t: string) => [...host.querySelectorAll('button')].find(b => (b.textContent || '').trim() === t);
  const click = async (el: Element | undefined) => {
    if (!el) throw new Error('找不到按钮');
    await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
  };

  it('★ 网络 / 服务端失败：给「重新加载」，点了重新取，成功后列出', async () => {
    fetchHistoryMock
      .mockResolvedValueOnce({ ok: false, code: 'NETWORK' })
      .mockResolvedValueOnce(page([entry('s1', '周三晚祷')]));
    await render();
    expect(text()).toContain(FAILED);
    await click(buttonByText('重新加载'));
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2);
    expect(items()).toBe(1);
    expect(text()).not.toContain(FAILED);
  });

  it('★ 403 不是成员：说清原因，不叫人稍后再试，也不给重新加载', async () => {
    fetchHistoryMock.mockResolvedValue({ ok: false, code: 'FORBIDDEN' });
    await render();
    expect(text()).toContain(FAILED);
    expect(text()).toContain('成员');
    expect(text()).not.toContain('稍后');
    expect(buttonByText('重新加载')).toBeUndefined();
  });

  it('★ 「加载更早」失败：说一声；再点一次成功后提示消失并接上', async () => {
    fetchHistoryMock
      .mockResolvedValueOnce(page([entry('s1', '周三晚祷')], 500))
      .mockResolvedValueOnce({ ok: false, code: 'NETWORK' })
      .mockResolvedValueOnce(page([entry('s2', '主日祷告')], null));
    await render();
    await click(buttonByText(MORE));
    expect(text()).toContain('更早的祷告会没有加载出来');
    expect(items()).toBe(1);
    await click(buttonByText(MORE));
    expect(text()).not.toContain('更早的祷告会没有加载出来');
    expect(items()).toBe(2);
  });
});
