/**
 * C-007 · SSE 建连期的「追赶」投递。
 *
 * roomStream 必须**先订阅**再去读起始游标与续传（两者都是 Postgres 往返）——
 * 否则这两个 await 期间发出的事件，这条连接收不到。可一旦先订阅，
 * 实时事件就可能早于 `ready` 与续传到达，而且与续传的行重复。
 *
 * 这个小状态机只管顺序与去重：
 *
 * ```
 * 追赶期   实时事件先进缓冲；续传直接发出并记下 id
 * goLive   缓冲按 eventId 升序冲刷，跳过续传里已发过的；之后清掉记录，实时事件直通
 * close    之后一概不发
 * ```
 *
 * 追赶结束后不再记 id：进程内总线 `dispatch()` 本来就对每个 eventId 只投一次。
 */
export interface CatchUpEvent { eventId: number }

export function createStreamCatchUp<E extends CatchUpEvent>(send: (e: E) => void) {
  let live = false;
  let closed = false;
  const buffered: E[] = [];
  const sentDuringCatchUp = new Set<number>();

  const emit = (e: E) => {
    if (closed) return;
    if (!live) {
      if (sentDuringCatchUp.has(e.eventId)) return;
      sentDuringCatchUp.add(e.eventId);
    }
    send(e);
  };

  return {
    /** 订阅回调：追赶期入缓冲，之后直通。 */
    onLive(e: E): void {
      if (closed) return;
      if (live) emit(e); else buffered.push(e);
    },
    /** 续传结果：追赶期直接发出（并记下 id 供去重）。 */
    replay(events: readonly E[]): void {
      for (const e of events) emit(e);
    },
    /** 追赶结束：按 id 顺序冲刷缓冲，跳过已发过的，然后切到直通。 */
    goLive(): void {
      if (closed || live) return;
      for (const e of [...buffered].sort((a, b) => a.eventId - b.eventId)) emit(e);
      buffered.length = 0;
      live = true;
      sentDuringCatchUp.clear();
    },
    close(): void {
      closed = true;
      buffered.length = 0;
      sentDuringCatchUp.clear();
    },
  };
}
