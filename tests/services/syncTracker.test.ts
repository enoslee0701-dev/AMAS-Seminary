import { describe, it, expect, vi } from 'vitest';
import { createSyncTracker } from '../../services/syncTracker';

/**
 * 通用同步追踪器的两条边界。
 *
 * ## 发送**之前**也要核身份
 *
 * `growthSyncService.flush()` 原来是这么写的：
 *
 * ```ts
 * if (getAssessmentIdentity() !== owner) return;   // 换人了，这份不是他的
 * await fetchAuthed(...)
 * ```
 *
 * —— 换人之后**根本不发**。而 tracker 第一版只在 await **之后**核，
 * 于是请求照发不误：服务端已经用新登录者的 token 收下了上一个人的内容，
 * 只是前端不记状态而已。**那已经写进去了，拦不回来。**
 * 迁移 growth 到 tracker 之前必须先补上这一道，否则等于把原有保护弄丢。
 * （监督在 2d208fc 的收口派单里点名。）
 */

const tracker = (owner: () => string | null, push: (p: unknown) => Promise<string | null>) =>
  createSyncTracker<unknown>({ available: () => true, currentOwner: owner, push: push as never });

describe('发送前的归属校验', () => {
  it('★ 发起后、真正发出去之前换了人：一次都不发', async () => {
    let who: string | null = 'u1';
    const pushMock = vi.fn(async () => null);
    const t = tracker(() => who, pushMock);

    /* run 的第一件事就该核一次 —— 这里在调用前就把人换掉，等价于
       「排队时是甲、轮到发的时候已经是乙」。 */
    who = 'u2';
    await t.run({ x: 1 }, 'u1');

    expect(pushMock).not.toHaveBeenCalled();
    expect(t.getStatus().state).toBe('idle');   // 也不该留下 syncing 这种假象
  });

  it('★ 同一个人：照常发', async () => {
    const pushMock = vi.fn(async () => null);
    const t = tracker(() => 'u1', pushMock);
    await t.run({ x: 1 }, 'u1');
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(t.getStatus().state).toBe('synced');
  });

  it('★ 重试同样在发送前核一次', async () => {
    let who: string | null = 'u1';
    const pushMock = vi.fn(async () => 'unavailable');
    const t = tracker(() => who, pushMock);
    await t.run({ x: 1 }, 'u1');
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(t.getStatus().state).toBe('failed');

    who = 'u2';
    await t.retry();
    expect(pushMock).toHaveBeenCalledTimes(1);   // 还是那一次，没有第二次
  });

  it('★ 旧的回来晚了不改写新的（原有边界不能被这次改动弄丢）', async () => {
    const release: Array<(r: string | null) => void> = [];
    const pushMock = vi.fn(() => new Promise<string | null>(res => { release.push(res); }));
    const t = tracker(() => 'u1', pushMock as never);

    const p1 = t.run({ n: 1 }, 'u1');
    const p2 = t.run({ n: 2 }, 'u1');
    release[1](null);            // 新的成功
    await p2;
    expect(t.getStatus().state).toBe('synced');
    release[0]('unavailable');   // 旧的迟到失败
    await p1;
    expect(t.getStatus().state).toBe('synced');
  });
});
