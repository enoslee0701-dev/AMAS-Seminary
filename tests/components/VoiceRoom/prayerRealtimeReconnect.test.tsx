import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 祷告室 realtime 客户端：断线重连的游标边界 —— T-020。
 *
 * `usePrayerRoomRealtime` 用 fetch 读 SSE。游标规则：
 *
 * ```
 * ready { cursor }      cursor = max(cursor, 服务端当前**全局**最大 event id)
 * room  { eventId }     cursor = max(cursor, eventId)
 * 重连                  GET /stream?since=<cursor>
 * ```
 *
 * 下面每条都是一个**有界**的复现：说清楚会丢什么、兜底是什么。
 * 真正的兜底是「每次连上都 full refresh」+ 面板自己的 10s 轮询 —— 事件只是失效提示。
 *
 * 另有一条不是边界而是缺陷，已修：`onVisible` 读的是挂载那一刻的 `healthy`（永远 false），
 * 于是连接正健康时每次切回前台 / 网络恢复都会**再开一条流**，旧流的 AbortController
 * 被覆盖，卸载时关不掉。
 *
 * 服务层整块替掉：fetchAuthed 返回一个由测试逐块喂数据的流。不连后端。
 */

interface FakeStream {
  url: string;
  push(text: string): void;
  end(): void;
  aborted(): boolean;
}

const streams: FakeStream[] = [];

function makeStream(url: string, signal?: AbortSignal | null) {
  const queue: Array<{ done: boolean; value?: Uint8Array }> = [];
  let waiting: { resolve: (r: { done: boolean; value?: Uint8Array }) => void; reject: (e: unknown) => void } | null = null;
  let isAborted = false;
  const enc = new TextEncoder();
  const deliver = (item: { done: boolean; value?: Uint8Array }) => {
    if (waiting) { const w = waiting; waiting = null; w.resolve(item); } else queue.push(item);
  };
  signal?.addEventListener('abort', () => {
    isAborted = true;
    if (waiting) { const w = waiting; waiting = null; w.reject(new DOMException('aborted', 'AbortError')); }
  });
  const reader = {
    read: () => new Promise<{ done: boolean; value?: Uint8Array }>((resolve, reject) => {
      if (isAborted) { reject(new DOMException('aborted', 'AbortError')); return; }
      const next = queue.shift();
      if (next) resolve(next); else waiting = { resolve, reject };
    }),
  };
  streams.push({
    url,
    push: (text) => deliver({ done: false, value: enc.encode(text) }),
    end: () => deliver({ done: true }),
    aborted: () => isAborted,
  });
  return { ok: true, status: 200, body: { getReader: () => reader } };
}

const fetchAuthedMock = vi.fn(async (url: string, init?: RequestInit) => makeStream(url, init?.signal));

vi.mock('../../../services/authService', () => ({
  fetchAuthed: (url: string, init?: RequestInit) => fetchAuthedMock(url, init),
}));

/* 动态导入：模块的 import.meta.env 在求值时定型，要先设好后端地址再加载（同 adminWriteFailures） */
let usePrayerRoomRealtime: typeof import('../../../components/VoiceRoom/usePrayerRoomRealtime')['usePrayerRoomRealtime'];

const BASE = 'https://api.example.test';
const handlers = {
  onFullRefresh: vi.fn(), onPrayer: vi.fn(), onSession: vi.fn(), onTheme: vi.fn(), onModeration: vi.fn(),
  onAccessLost: vi.fn(),
};

function Probe() {
  usePrayerRoomRealtime('prayer_room', true, handlers);
  return null;
}

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
};
const ready = (cursor: number) => `event: ready\ndata: {"cursor":${cursor},"serverNow":1}\n\n`;
const room = (eventId: number, type = 'prayer.changed') =>
  `event: room\ndata: {"eventId":${eventId},"roomId":"prayer_room","type":"${type}","createdAt":1}\n\n`;
const since = (s: FakeStream) => new URL(s.url).searchParams.get('since');

/** 当前这条流喂完数据后断开，并走完一次退避（Math.random 固定为 0.5 → 恰好 1000ms 起步）。 */
const dropAndReconnect = async (s: FakeStream, chunks: string[] = [], backoffMs = 1000) => {
  for (const c of chunks) s.push(c);
  await settle();
  s.end();
  await settle();
  await act(async () => { vi.advanceTimersByTime(backoffMs); });
  await settle();
};

beforeEach(async () => {
  streams.length = 0;
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.resetModules();
  (globalThis as any).__TEST_VITE_API_BASE_URL = BASE;
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = BASE;
  ({ usePrayerRoomRealtime } = await import('../../../components/VoiceRoom/usePrayerRoomRealtime'));
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<Probe />); });
  await settle();
});

afterEach(() => {
  try { act(() => root.unmount()); } catch { /* 个别用例自己卸载过 */ }
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (globalThis as any).__TEST_VITE_API_BASE_URL;
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = '';
});

describe('游标边界（有界复现）', () => {
  it('★ 重连带的 since = max(ready 游标, 收到过的最大 eventId)', async () => {
    expect(streams).toHaveLength(1);
    expect(since(streams[0])).toBeNull();                      // 首连不带 since

    await dropAndReconnect(streams[0], [ready(50), room(51)]);
    expect(streams).toHaveLength(2);
    expect(since(streams[1])).toBe('51');
  });

  it('★ ready 之后、续传送达之前断开：之间那段事件不会再被续传 —— 兜底是每次连上都 full refresh', async () => {
    await dropAndReconnect(streams[0], [ready(5), room(6)]);
    expect(since(streams[1])).toBe('6');

    /* 第二条连接：服务端先发 ready（全局最大 50），还没来得及把 7…50 里属于本房间的补过来就断了 */
    await dropAndReconnect(streams[1], [ready(50)], 2000);
    expect(streams).toHaveLength(3);
    expect(since(streams[2]), '游标已被 ready 抬到 50：7…50 之间本房间的事件从此不会被续传').toBe('50');

    /* 界：每条真正连上的流都触发了一次 full refresh，状态靠 REST 取回，不靠续传 */
    expect(handlers.onFullRefresh).toHaveBeenCalledTimes(3);
  });

  it('★ 服务端 ready 游标比本地小（事件日志被重置）：游标不回退，但实时事件照样生效', async () => {
    await dropAndReconnect(streams[0], [ready(100)]);
    expect(since(streams[1])).toBe('100');

    streams[1].push(ready(3));
    streams[1].push(room(4));
    await settle();
    await act(async () => { vi.advanceTimersByTime(150); });   // 120ms 合并窗口
    expect(handlers.onPrayer, '客户端不按游标过滤实时事件').toHaveBeenCalledTimes(1);

    await dropAndReconnect(streams[1], [], 2000);
    expect(since(streams[2]), '游标只增不减：重置后 id ≤ 100 的事件都不会被续传').toBe('100');
  });
});

describe('同一时刻只保留一条流（缺陷，已修）', () => {
  it('★ 连接健康时切回前台：只做 full refresh，不再开第二条流', async () => {
    streams[0].push(ready(1));
    await settle();
    const refreshes = handlers.onFullRefresh.mock.calls.length;

    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await settle();

    expect(handlers.onFullRefresh.mock.calls.length).toBe(refreshes + 2);
    expect(fetchAuthedMock, '健康的连接不该被重复建立').toHaveBeenCalledTimes(1);
  });

  it('★ 卸载时每一条打开过的流都被中止', async () => {
    streams[0].push(ready(1));
    await settle();
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();

    act(() => root.unmount());
    await settle();
    const leaked = streams.filter(s => !s.aborted()).map(s => s.url);
    expect(leaked, `卸载后仍开着的流：${leaked.join(', ')}`).toEqual([]);
  });

  it('★ 断线等退避期间切回前台：立即重连一次，退避计时器到点后不再重复建连', async () => {
    streams[0].push(ready(1));
    await settle();
    streams[0].end();
    await settle();
    expect(streams).toHaveLength(1);                           // 还在退避

    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();
    expect(streams).toHaveLength(2);                           // 前台触发的立即重连
    streams[1].push(ready(1));
    await settle();

    await act(async () => { vi.advanceTimersByTime(5000); });  // 原来那个退避计时器早该到点
    await settle();
    expect(streams, '退避计时器不该在已连上之后再开一条').toHaveLength(2);
    expect(streams[1].aborted()).toBe(false);
  });
});

describe('静默卡死的连接（配合上面的修复）', () => {
  /* 修复之前，每次切回前台都会顺手再开一条流，碰巧把卡死的连接「替换」掉（代价是泄漏）。
     现在健康时不再重连，就得靠服务端每 25s 一次的 `: hb` 心跳判断连接是否还活着。 */
  it('★ 60s 内一个字节都没收到：中止这条流并按退避重连，since 带上游标', async () => {
    streams[0].push(ready(7));
    await settle();
    await act(async () => { vi.advanceTimersByTime(60_000); });
    await settle();
    expect(streams[0].aborted()).toBe(true);

    await act(async () => { vi.advanceTimersByTime(1000); });
    await settle();
    expect(streams).toHaveLength(2);
    expect(since(streams[1])).toBe('7');
  });

  it('☐ 心跳按时到达：连接一直保留，不重连', async () => {
    streams[0].push(ready(7));
    await settle();
    for (let i = 0; i < 6; i++) {
      await act(async () => { vi.advanceTimersByTime(25_000); });
      streams[0].push(': hb\n\n');
      await settle();
    }
    expect(streams).toHaveLength(1);
    expect(streams[0].aborted()).toBe(false);
  });
});

/**
 * C-008 · 失去访问权之后不再重连。
 *
 * 服务端 30s 复查一次 membership，撤销后发 `closed { reason: 'membership_revoked' }` 并断开。
 * 客户端原来把它当普通断线：退避重连 → 服务端 403（已不是成员）→ 再退避……
 * 上限 30s 一次，永远不停。401 / 5xx / 断网仍按原样退避重连。
 */
describe('C-008 · 失去访问权', () => {
  const denied = (status: number) => ({ ok: false, status, body: null });

  it('★ 收到 closed: membership_revoked → 通知面板，之后不再重连（前台切换也不重连）', async () => {
    streams[0].push(ready(1));
    streams[0].push('event: closed\ndata: {"reason":"membership_revoked"}\n\n');
    await settle();
    expect(handlers.onAccessLost).toHaveBeenCalledWith('membership_revoked');

    await act(async () => { vi.advanceTimersByTime(120_000); });
    await settle();
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();
    expect(fetchAuthedMock).toHaveBeenCalledTimes(1);
  });

  it('★ 重连时服务端 403（已不是成员）→ 通知面板，停止重连', async () => {
    fetchAuthedMock.mockImplementationOnce(async () => denied(403) as any);
    streams[0].end();
    await settle();
    await act(async () => { vi.advanceTimersByTime(1000); });
    await settle();
    expect(fetchAuthedMock).toHaveBeenCalledTimes(2);
    expect(handlers.onAccessLost).toHaveBeenCalledWith('forbidden');

    await act(async () => { vi.advanceTimersByTime(120_000); });
    await settle();
    expect(fetchAuthedMock).toHaveBeenCalledTimes(2);
  });

  it('☐ 503 / 401 不是失去访问权：照常退避重连，不通知面板', async () => {
    fetchAuthedMock
      .mockImplementationOnce(async () => denied(503) as any)
      .mockImplementationOnce(async () => denied(401) as any);
    streams[0].end();
    await settle();
    await act(async () => { vi.advanceTimersByTime(1000); });   // 第 2 次：503
    await settle();
    await act(async () => { vi.advanceTimersByTime(2000); });   // 第 3 次：401
    await settle();
    await act(async () => { vi.advanceTimersByTime(4000); });   // 第 4 次：正常流
    await settle();
    expect(fetchAuthedMock).toHaveBeenCalledTimes(4);
    expect(handlers.onAccessLost).not.toHaveBeenCalled();
  });
});
