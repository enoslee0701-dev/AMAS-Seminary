# checkpoint 报告 · 2026-09-16（T-032）

## 1. 固定点

| 项 | 值 |
|---|---|
| 分支 | `csc/2026-09-14`（未 push） |
| 验证所用 SHA | **`a7c1f6f6f10a96632535c311229841221e865648`**（T-031 提交） |
| 上一个 checkpoint | `5baf3ba`（T-024，报告 `checkpoint-2026-09-15.md`） |
| 本阶段提交 | 7 个（T-025…T-031）；本报告随后单独提交为 `csc: T-032` |
| 验证输出归档 | [`checkpoint-verify-2026-09-16.txt`](checkpoint-verify-2026-09-16.txt)（每步命令、完整输出、`exit=` 与耗时） |

## 2. 全量离线验证结果

全部离线：不连真实 Supabase / LiveKit / 模型；浏览器回归跑在假 Supabase 上。

| 步骤 | 命令 | 退出码 | 结果 |
|---|---|---|---|
| V1 | `./scripts/verify.sh` | **0** | 前后端 tsc；后端失败路径 37/37；`npm test` **135 文件 / 1482 用例**；`VERIFY OK`（16s） |
| V2 | `cd backend && npm run test:local` | **0** | **336 / 336**（14s） |
| V3 | `node scripts/check-sqlite-native.mjs` | **0** | Node v24.19.0（ABI 137），sqlite 3.53.1，内存库读写 3 行 |
| V4 | 构建到 scratchpad + `node scripts/check-dist-assets.mjs` | **0** | 构建成功，42 处本地资源引用全部存在 |
| V5 | `npm run test:regression` | **1** | `verify-room-presence` 54/54、`verify-room-reading-position` 44/44、`verify-rooms-render` **50/51**；`&&` 串联在此停下，`verify-phase5` 与 `verify-system-room-moderator` **未执行** |

V5 的唯一失败项：`FAIL 讲道室：专属内容出现「讲章」`。与 2026-09-14（T-009）那次结果相同，本阶段没有改动房间渲染相关代码，
**这不是本阶段引入的回归，但一直未处理**。

验收门槛（verify.sh 退出 0、记录固定 SHA）满足；全量离线验证整体**不是全绿**，差 V5 这一条。

## 3. 本阶段任务状态

| 任务 | 级别 | 提交 | 结果 |
|---|---|---|---|
| T-025 | GREEN | `a4c4863` | 祷告室请求路径离线边界 11 条（三家浏览器断网文案、超时、body 中断、结构化错误） |
| T-026 | GREEN | `628b95d` | **修**：`subscribeRoom` 重复取消会误删别的连接的订阅（修前 1 红）；监听清理静态检查 10 条 |
| T-027 | GREEN | `0dc7070` | 历次祷告会空 / 失败 UI 回归 8 条；**修**：答复缺 `sessions` 时组件崩溃（修前 1 红） |
| T-028 | YELLOW | `42f125c` | Android 失败提示与 wrapper 依赖复核报告；wrapper 未动 |
| T-029 | GREEN | `340aeb4` | **修**：health 的 liveKit 判据与 token 端点不一致；Agora 未配置 500 → 503（修前 2 红） |
| T-030 | GREEN | `029599c` | **修**：AI 客服与代祷发布同一任务内连点会发两次请求（修前 6 红） |
| T-031 | YELLOW | `a7c1f6f` | 真机验收 9 项前置依赖与 NOT_RUN 清单 |
| T-032 | GREEN | 本报告 | —— |

YELLOW 两项（T-028、T-031）待 Luna 复核。

## 4. 工作区状态（验证时）

15 项用户未提交改动与 `uncommitted-2026-09-15.md` 所列一致，原样未动（`gradle-wrapper.properties` 仍为 8.9）。
验证时多出的只有本次归档 `docs/csc/checkpoint-verify-2026-09-16.txt`，随本报告提交。
V5 的截图写入 `.tmp-shots/`，没有碰 `screenshots/`。

## 5. 需要人决定的事

| 事项 | 谁 |
|---|---|
| 队列在 T-032 之后清空 | Luna 补新任务 |
| 工作区 wrapper 8.9 去留（`android-wrapper-review-2026-09-16.md` 建议回到入库的 8.14.3） | Enos / Luna |
| 本机是否安装 Android SDK、JDK 21、完整 Xcode | Enos |
| 真机验收所需账号与凭据（staging、LiveKit、SMTP、Apple / APNs），见 `device-acceptance-prereqs-2026-09-16.md` §3 | Enos |
| BLOCKED.md 里已不成立的条目（T-005 better-sqlite3 已解决；09-14、09-15 的几条 QUEUE 旧条目） | Luna 清理 |

## 6. 发现但未修（建议作为后续任务）

| 来源 | 问题 |
|---|---|
| V5 | `verify-rooms-render`「讲道室：专属内容出现『讲章』」失败，且导致后两个回归脚本不执行 |
| T-027 | 历次祷告会失败文案对 403 也说「请稍后再试」；失败状态没有重试按钮；「加载更早」失败无提示 |
| T-020 | 服务端 `roomStream` 在 ready / 续传之后才订阅（窗口内事件该连接收不到）；membership 撤销后客户端无限退避重连 |
| T-017 | 429 / 408 被归为 `rejected` 且不可重试；公告服务 200 但 body 非 JSON 时报「连不上」 |
| T-013 | `classifyVoiceError(Object.create(null))` 自身抛错；Firefox 拒绝麦克风被归为连接失败 |
| T-018 | 未配置后端时代祷墙仍显示「还没有人分享代祷」 |
| T-012 / T-023 / T-028 | `gradlew` 无可执行位且被转成 CRLF；Capacitor 包版本不齐；wrapper 无 `distributionSha256Sum`；`.tmp-shots/` 未 gitignore |
