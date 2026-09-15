# PROJECT_STATE.md — Claude 进度日志（只追加，不重写）

## 当前分支
csc/2026-09-14

## 模式
ASTRA_UNAVAILABLE_MODE: on

## 日志（每完成一个任务追加一行）
- 2026-09-14 13:05 | T-001 | done | 68f9b52 | 安装 CLAUDE.md / BLOCKED.md / scripts/verify.sh（已 chmod +x），PROJECT_STATE 由模板建立
- 2026-09-14 13:06 | T-002 | done | 672649a | 工作分支 csc/2026-09-14（自 b5f3371 建）；用户 13 项未提交改动与全部未合并提交原样保留，提交只列本次新增文件
- 2026-09-14 13:07 | T-003 | done | (本次) | 首轮 verify.sh 退出码 0：Java 步无模块跳过、HTML 3 个文件通过、vitest 121 文件 1356 用例全绿；结果存 docs/csc/verify-first-run.txt
- 2026-09-14 13:09 | T-004 | done | (本次) | 覆盖盘点发现缺类型检查（vitest 只转译不查类型）；新增 scripts/regress.sh：前端 `npx tsc --noEmit` + 后端 `cd backend && npx tsc --noEmit`。独立运行命令：`bash scripts/regress.sh`（退出码 0），verify.sh 第 3 步会自动调用
- 2026-09-14 13:15 | T-005 | done | (本次) | 首个可本地复现的非 RED 失败：`npm run verify:ui-flows` 十三条全挂在「找不到 Chrome」—— 脚本的 Chrome 探测只列 Windows（或 Windows+Linux）路径，而机器上装着 Chrome。新增 scripts/helpers/chrome.mjs（按平台给候选、CHROME_PATH 优先、失败时打印试过哪些路径），15 个脚本改用它。复现命令 `node scripts/verify-discover-exit.mjs`：修前退出 1「找不到 Chrome」→ 修后 47/47 PASS。未删改任何测试
- 2026-09-14 13:12 | T-006 | done | (本次) | 为 T-005 补 tests/scripts/chromeDetection.test.ts（4 条）：CHROME_PATH 优先与不存在时不当真、当前平台候选非空、**护栏：不许再出现只认单一平台的探测**。把 verify-touch-targets.mjs 还原成修前状态时该护栏立刻转红，还原回来即绿。随 vitest 跑，因此在 ./scripts/verify.sh 第 3 步内执行：122 文件 1360 用例全绿，VERIFY OK
- 2026-09-14 13:16 | T-007 | done | (本次) | CURRENT_STATE「验证脚本（改动后必跑）」与现状对不上：前端写「187」而实测 122 文件 / 1360 用例；后端那条 `npm run test:local` 在本机因 better-sqlite3 ABI 不匹配（NODE_MODULE_VERSION 127 vs 137）根本起不来，却列为必跑。已改为实测数字 + 复现方式，并新增「当前跑不起来的一项」如实标 NOT_RUN；另补一句 Chrome 路径现由 scripts/helpers/chrome.mjs 跨平台探测。检查命令：`npx vitest run` 的 Tests 计数与文档中的 1360 一致
- 2026-09-14 13:20 | T-008 | done | (本次) | 最终门槛 `scripts/verify.sh` 退出 0（122 文件 1360 用例 + 前后端 tsc）；完成报告 docs/csc/report-2026-09-14.md；BLOCKED.md 记两条（better-sqlite3 ABI 需 npm rebuild；队列已空需 Luna 补货）
- 2026-09-14 13:20 | QUEUE_EMPTY | —— | —— | T-001…T-008 全部 [x]，按 CLAUDE.md 停止，等 Luna 补货
- 2026-09-14 13:42 | T-009 | done | (本次) | better-sqlite3 在 Node v24.19.0（ABI 137）下已可加载 —— .node 的 ctime 为 13:29，即 T-008 后按 Enos 批准完成了 rebuild，本次未再重编。新增 `node scripts/check-sqlite-native.mjs`（只开 :memory:，建表/事务写 3 行/读回比对，退出 0；加载失败时区分 MODULE_NOT_FOUND 与 ABI 不匹配并给修法）+ tests/scripts/sqliteNative.test.ts（2 条，随 vitest 进 verify.sh）。附带核对：backend `npm run test:local` 299/299；根 `npm run test:regression` 能起但 verify-rooms-render 50/51（FAIL「讲道室：专属内容出现『讲章』」），未在本任务处理。CURRENT_STATE 的「当前跑不起来的一项」据实改写。注意：test:regression 会重写 screenshots/rooms、phase5 下的 png（这些原本就是未提交改动，本次被新截图覆盖，未提交）。verify.sh 退出 0：123 文件 1362 用例
- 2026-09-15 | T-010 | done | (本次) | 复现：DB_PATH 显式指向「非 SQLite 文件 / 目录 / 上级是普通文件」时，db.ts 原样抛 SQLITE_NOTADB / SQLITE_CANTOPEN / EEXIST，前两条错误里连路径都没有。先写 backend/src/test/db-open-failure.test.ts 真进程 3 条 → 修前 3 红 1 绿；新增 backend/src/dbOpen.ts（openSqlite + DbOpenError：点名文件、底层错误码、一句该查什么、保留 cause；打开期 pragma 一并包住，失败时 close 半开连接），db.ts 改走它，行为只变错误信息。测试共 10 条全绿（含 :memory: 正常路径、上级目录自动创建、失败不改动原文件）；接入 backend test:local（309/309）与 scripts/regress.sh 第 3 步。检查命令：`bash scripts/regress.sh`（退出 0）。verify.sh 退出 0：123 文件 1362 用例
- 2026-09-15 | T-011 | done | (本次) | 审核 realtime 恢复分支（emit / eventsSince 续传 / currentEventId 起始游标 / sweep / roomStream membership 复查 记日志；pollOnce、dispatch 订阅者异常、前端重连 静默）。日志字段 room·type 不敏感，但错误信息原样 `(e as Error).message`：实测 SUPABASE_URL 带 user:pass@ 时 fetch 报错复述整条 URL，网关回显请求头时 StagingRequestError 带出 service-role key。先写 backend/src/test/realtime-log-redaction.test.ts → 修前 8 红；新增 backend/src/realtime/logRedact.ts（redactSecrets / safeErrorMessage：抹配置密钥原值、URL userinfo、Bearer、JWT、apikey/password=…，保留 HTTP 状态与约束名），5 处恢复日志改用它。静态检查 tests/scripts/realtimeLogRedaction.test.ts（8 条）：每个 catch 必须登记为记日志或静默、记日志只许 safeErrorMessage(e)、日志参数不含凭据字段、数据层不写日志、前端流 URL 不带 token；变异验证（改回 .message）静态 2 红 + 行为 2 红。后端测试 14 条接入 test:local（323/323）与 regress.sh 第 3 步。未改鉴权、密钥本身或其来源。verify.sh 退出 0：124 文件 1370 用例
