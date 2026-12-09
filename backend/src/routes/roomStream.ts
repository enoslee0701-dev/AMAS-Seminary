import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { activeUserUuid, requireRoomExists, requireRoomMember, isMember } from '../middleware/roomAuth.js';
import { subscribeRoom, eventsSince, currentEventId, type RoomEvent } from '../realtime/roomEvents.js';
import { safeErrorMessage } from '../realtime/logRedact.js';
import { createStreamCatchUp } from '../realtime/streamCatchUp.js';
import { stageStore } from '../stage/store.js';
import { liveStore } from '../live/store.js';
import { boardStore } from '../board/store.js';

/**
 * 房间事件流（Phase 3）。
 *
 * ## Transport 选择：authenticated fetch streaming（SSE 格式）
 *
 * 本项目的 JWT 只走 `Authorization: Bearer`。浏览器的 `EventSource` 与
 * `WebSocket` 都**无法设置自定义请求头**，用它们就得把 token 塞进 URL query
 * ——会进 access log、Referer、代理日志。因此改用 `fetch()` + ReadableStream
 * 读取 SSE 文本流：能带 Bearer 头，能直接复用 Express 的
 * requireAuth → requireRoomExists → requireRoomMember 守卫链。
 *
 * Realtime 只做**失效通知**，不接受任何业务命令（§2）——
 * 这是一条单向流，写操作一律继续走 REST。
 *
 * ## 鉴权与隔离
 * - 未认证 → 401；非成员 → 403（§22）
 * - 订阅严格按 URL 上的 roomId，且该 roomId 已通过 membership 校验，
 *   因此改 roomId 订阅别人的房间会被 403（§24）
 * - 连接期间每 30 秒复查一次 membership：用户显式 Leave 后，
 *   旧连接必须失效，不能继续收事件（§23）
 */

const HEARTBEAT_MS = 25_000;      // 心跳，兼容会掐死静默连接的反向代理
const MEMBERSHIP_RECHECK_MS = 30_000;

export function registerRoomStreamRoutes(app: Express): void {
  /**
   * GET /api/rooms/:roomId/stream?since=<lastEventId>
   * `text/event-stream`，只发失效通知，不含任何业务数据。
   */
  app.get('/api/rooms/:roomId/stream', requireAuth, requireRoomExists, requireRoomMember,
    // DB-13C：取起始游标与断线续传都要读 Postgres，因此 handler 是 async。
    // SSE 连接在 handler 返回后仍然活着（res 不 end），async 不影响这一点。
    async (req: Request, res: Response) => {
      const userId = activeUserUuid(req);   // 成员表存的是 Supabase 编号，不是 principal.user.id
      if (!userId) { res.status(401).end(); return; }
      const { roomId } = req.params;

      res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',   // no-transform 阻止代理/CDN 缓冲
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',                   // nginx 不缓冲
      });
      res.flushHeaders?.();

      const send = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      // C-007：**先订阅、先挂清理，再做任何 await。**
      // 原来在读起始游标与续传（两次 Postgres 往返）之后才订阅：那两个 await 期间发出的事件
      // 这条连接收不到；close 回调也要等 await 结束才注册，期间断开的连接从此没人清理。
      // 追赶期的实时事件先进缓冲，续传发完后按 eventId 去重冲刷（realtime/streamCatchUp.ts）。
      const delivery = createStreamCatchUp<RoomEvent>(e => send('room', e));
      const unsub = subscribeRoom(roomId, (e: RoomEvent) => delivery.onLive(e));
      // 语音房 2.0：台上状态在内存里，不写事件日志（也就不需要改数据库枚举）。
      // 只发「台上变了 + 新 revision」，客户端回 GET /stage 拿完整状态——与 room 事件同一原则。
      const unsubStage = stageStore.subscribe(roomId, s => send('stage', { revision: s.revision }));
      // V-09 房间看板（歌词 / 提纲 / 轮流读经）：同样只发 revision，客户端回 GET /board。
      const unsubBoard = boardStore.subscribe(roomId, b => send('board', { revision: b.revision }));
      // V-06 公屏 / 回应：量大且本来只在内存，`live` 事件直接带内容（§7.6）。提问只发失效通知（匿名不外泄）。
      // 「某人被禁言」只告诉本人和主持，不广播给全房。
      const isManagerConn = Boolean(req.room?.isManager);
      const unsubLive = liveStore.subscribe(roomId, e => {
        if (e.type === 'banned' && !isManagerConn && e.userId !== userId) return;
        send('live', e);
      });

      let hb: NodeJS.Timeout | undefined;
      let recheck: NodeJS.Timeout | undefined;
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        clearInterval(hb);
        clearInterval(recheck);
        delivery.close();
        unsub();
        unsubStage();
        unsubLive();
        unsubBoard();
      };
      req.on('close', cleanup);
      res.on('close', cleanup);

      // 先告知当前 cursor，客户端据此对齐 lastEventId。
      // DB-13C：事件日志在 Postgres，取游标与续传都成了网络往返，因此是 async。
      const cursor = await currentEventId();
      if (cleaned) return;
      send('ready', { cursor, serverNow: Date.now() });

      // 断线续传：把 since 之后的事件补齐。
      // 客户端拿到后仍会做一次 full refresh，因此即使补不全也不会永久 stale（§8）。
      const since = Number(req.query.since ?? 0);
      if (Number.isFinite(since) && since > 0) {
        const missed = await eventsSince(roomId, since);
        if (cleaned) return;
        delivery.replay(missed);
      }
      delivery.goLive();

      hb = setInterval(() => { res.write(': hb\n\n'); }, HEARTBEAT_MS);
      // §23 membership 被撤销后必须断开，不能让旧长连接继续收事件
      recheck = setInterval(() => {
        // 回调本身不能是 async（setInterval 不等待），因此用 void + 内部 catch。
        // isMember 在 DB-12 后是异步的；漏掉 await 会让 Promise 恒为真值，
        // 取反恒 false —— membership 撤销后连接不会被断开，§23 的保护失效。
        void (async () => {
          try {
            const stillHost = req.room?.hostId === userId;
            if (!stillHost && !(await isMember(roomId, userId))) {
              send('closed', { reason: 'membership_revoked' });
              cleanup();
              res.end();
            }
          } catch (e) {
            // 查不到就保守处理：不主动断开，等下一个周期重试。
            console.error('[roomStream] membership recheck failed:', safeErrorMessage(e));
          }
        })();
      }, MEMBERSHIP_RECHECK_MS);
    });
}
