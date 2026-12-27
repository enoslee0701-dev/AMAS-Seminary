# DB-13C REALTIME CUTOVER + SQLITE WRITE FLOOR REPORT

报告已写入 [docs/operations/DB-13C-REALTIME-CUTOVER-REPORT.md](docs/operations/DB-13C-REALTIME-CUTOVER-REPORT.md)（在交付分支上），供 Codex 独立验收。

```
DB-13B CLOSED:                          YES
D-43 CATALOG ADMIN MUTATION:            DEFERRED
ROOM REALTIME EVENT CUTOVER:            PASS
EVENT ID SOURCE:                        POSTGRES IDENTITY
EVENT RESUME:                           PASS
ROOM ISOLATION:                         PASS
RETENTION SWEEP:                        PASS
CROSS-INSTANCE DURABLE VISIBILITY:      PASS
SQLITE room_realtime_events RUNTIME ACCESS:  0
ACTIVE SQLITE WRITE TABLES:             1
ACTIVE SQLITE WRITE TABLE NAMES:        users
CANONICAL SQLITE FINGERPRINT UNCHANGED: YES
PERSONAS CREATED:  NO   ·   0027 TOUCHED:  NO   ·   DB-4 TOUCHED:  NO
BACKEND TESTS:      264/264
FRONTEND TESTS:     187/187 (21 files)
VERIFY LOCAL RELEASE: PASS (exit 0)
GITHUB CI:          NOT RUN —— 未推送（见交付边界）
FINAL COMMIT:       c5d1c5c（分支 worktree-db-13c-realtime，基于 099f59b，单个提交）
ORIGIN/MAIN == LOCAL HEAD: N/A —— origin/main 仍为 099f59b
SAFE TO CLOSE DB-13C: YES（代码与门禁层面；main 推送待 Codex 评审）
```

## 一处要先纠正我自己的判断

我一开始说 worktree 里 `verify:local-release` 大概率跑不了。**那是错的**——你让我先尝试再下结论是对的：`npm ci` 走本地缓存几秒装好，Puppeteer 用了既有浏览器缓存，全套门禁（前端 187、后端 264、5 个浏览器回归）在隔离副本里 exit 0 跑通。

## 三处照 live schema 实现、没有靠猜

`id` 是 `GENERATED ALWAYS AS IDENTITY` —— 不传、不算 `max+1`，`eventId` 取自 Postgres 返回行。`room_id` **有外键到 `app_rooms.id`**（SQLite 版没有这个约束）。`created_at` 是 `timestamptz` 而线协议仍是 epoch 毫秒，双向显式转换并有往返断言。

还有一个 SQLite 时期不存在的陷阱：`bigint` 经 PostgREST 回来可能是**字符串**，不显式收敛成 number 的话 `id > since` 会变成字符串比较，第 10 个事件排到第 9 个前面（`'10' < '9'`），续传游标整个错乱。

## 一处刻意的行为决定

`emitRoomEvent` 失败时**记日志返回 null，不抛**。9 个调用点都在业务写成功**之后**——让一次通知失败把 200 变成 500，会让客户端以为操作没成功而重试，比少收到一次变更提示糟得多。读路径同样降级（续传返回空数组、游标返回 0）。这四条都有注入故障的断言覆盖：我给 harness 加了 `failTable()`，专门测这条新出现的失败模式。

## 多实例口径按要求精确表达

启动日志同时给出两句：事件日志 `CROSS-INSTANCE VISIBLE`，整个后端 `NOT YET FULLY VERIFIED`（legacy 身份仍在本地 SQLite）。并有断言**禁止**出现 `SINGLE-INSTANCE` 或 "fully supports multiple instances" 这类措辞，防止日后被改成夸大版本。

## D-43 的更正

我独立复核了 live schema，你的修正成立：`availability` 默认 `in_development`、`sort_order` 默认 `0`。我初版写的「NOT NULL 而 App 侧没有对应输入」确实暗示了技术上写不进去，那是错的。已改记为 `DEFERRED PRODUCT OWNERSHIP DECISION / NON-BLOCKING`，并写明真正的阻塞是产品契约缺失（新课默认上架还是在建？谁定排序？缩略图 provenance 归谁？删除权归谁？），以及「不得为消灭 501 而猜默认值/硬塞 thumbnail/误用 created_by_provenance/允许删 canonical 行/另建目录」。本阶段未新增课程管理 UI。

## 剩余阻塞（如实）

- **未推 main、CI NOT RUN** —— 按授权交付在隔离分支，main 推送由你评审。
- **`website-review-report.md` 未读到** —— 本机仓库根与 Desktop 三层内都没有这个文件。你说的是 "when available"，届时我可补读。
- **真实 staging 多用户 realtime 验收仍 blocked** —— 未创建 persona，也未向任何在用 system room 注入测试事件（无法证明完全隔离不触发真实客户端，所以不做）。只做了只读 schema/行数核验。

原始 checkout 与其 `.gitignore` 改动全程未被触碰；原始 `backend/data/amas.sqlite` 的 size / mtime / sha256 三项与开工前完全相同。

已停下等你验收。