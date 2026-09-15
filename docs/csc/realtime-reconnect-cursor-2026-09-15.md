# realtime 客户端断线重连 · 游标边界审核（T-020）

- 时间：2026-09-15，分支 `csc/2026-09-14`
- 范围：`components/VoiceRoom/usePrayerRoomRealtime.ts`（客户端）与 `backend/src/routes/roomStream.ts`（建连顺序）
- 复现：`tests/components/VoiceRoom/prayerRealtimeReconnect.test.tsx`（8 条，fetchAuthed 替换为逐块喂数据的假流，不连后端）
- 未改动任何安全配置：鉴权、membership 复查、token 传递方式（仍只走 Authorization 头）均未触碰

## 1. 游标规则

```
ready { cursor }   cursor = max(cursor, 服务端当前**全局**最大 event id)
room  { eventId }  cursor = max(cursor, eventId)
重连               GET /api/rooms/:roomId/stream?since=<cursor>
每次连上           onFullRefresh()（§10）
```

事件只是「有东西变了」的提示，状态靠 REST 取回。兜底有三层：每次连上都做 full refresh、
页面重新可见时 full refresh、祷告室面板每 10s 轮询一次（`POLL_MS`）。

## 2. 有界复现（行为保持不变，测试把界钉住）

| # | 边界 | 会丢什么 | 兜底 / 界 |
|---|---|---|---|
| B1 | 重连的 `since` = max(ready 游标, 收到过的最大 eventId) | —— | —— |
| B2 | 服务端先发 `ready`，本房间的续传还没送达就断线 | 游标已被抬到全局最大值，`(上次 eventId, ready 游标]` 之间本房间的事件**从此不会被续传** | 每条连上的流都触发一次 full refresh（测试断言 3 条流 = 3 次） |
| B3 | 服务端 `ready` 游标小于本地（事件日志被重置、id 重新起算） | 游标只增不减：重置后 id ≤ 旧游标的事件不会被续传 | 客户端不按游标过滤实时事件，照样触发失效；连上即 full refresh |

## 3. 缺陷（已修，先复现后修）

| # | 缺陷 | 修前 | 修法 |
|---|---|---|---|
| D1 | `onVisible` 读的是挂载那一刻的 `healthy`（state 不在 effect 依赖里，永远是 false） | 连接健康时，每次切回前台或 `online` 事件都**再开一条流**；旧流的 AbortController 被覆盖 | 用 `healthyRef` 给监听器读 |
| D2 | 同上，旧流没人中止 | 卸载后仍有流开着（服务端那边也挂着订阅与 30s membership 复查定时器） | `connect()` 开新流前先中止上一条 |
| D3 | 断线后在退避等待期间切回前台 | 前台立即重连一次，原退避计时器到点后**再开一条** | 记下退避计时器，`connect()` 与卸载时清掉；被取代的连接进入 catch 时不再排重连 |
| D4 | 修 D1 之后的配套：连接静默卡死（半开 TCP）时 `reader.read()` 永不返回 | 修前碰巧靠 D1 的重复建连「替换」掉；修后若不处理就会一直挂着 | 看门狗：60s 内一个字节都没收到（服务端每 25s 发 `: hb`）就中止并按退避重连 |

修前：D1–D3 三条用例红（重复 full refresh 5 次 vs 期望 3 次、卸载后 1 条流未中止、退避后多出第 3 条流）；
D4 用例红（60s 无数据后流未中止）。修后 8/8，连跑 3 次稳定。

## 4. 未复现、只记录：服务端建连窗口

`roomStream.ts` 的顺序是：

```
flushHeaders → await currentEventId() → send ready → await eventsSince(...) → subscribeRoom(...)
```

客户端在拿到响应头时就发起 full refresh。若某个事件在「REST 快照已读完」之后、`subscribeRoom` 之前发出，
这条连接收不到它的实时推送；若它的 id 又 ≤ `ready` 游标，下次重连也不会续传。

- 界：面板 10s 轮询、下一次同类事件、页面重新可见，最迟 10s 内自愈。
- 为什么没做复现：需要起真实后端进程并走鉴权与 membership（`requireAuth → requireRoomExists → requireRoomMember`）。
  `backend/src/test/helpers/supabaseHarness.ts` 的 `delayTable('app_room_realtime_events', ms)` 可以把
  `currentEventId()` 的响应拖慢，使窗口变得确定 —— 可作为后续任务。
- 可选修法（未做，涉及服务端建连语义，需复核）：先 `subscribeRoom` 并缓冲，再发 `ready` 与续传，最后按 id 去重冲刷缓冲。

## 5. 其它观察（未改）

- 服务端 `closed { reason: 'membership_revoked' }` 后客户端按普通断线处理，之后每次重连都会拿到 403，
  按退避（上限 30s）无限重试。不会造成错误状态，但会持续产生请求。
- 续传单次上限 200 条（`eventsSinceForRoom` 的 `limit`），长时间断线时截断；因 full refresh 兜底，影响仅限提示。
