# checkpoint 报告 · Claude 自拟任务阶段（C-015）

Luna（GPT）额度用尽期间，Enos 授权 Claude 按自己的方向继续推进。本阶段的任务单是
[`claude-backlog-2026-09-16.md`](claude-backlog-2026-09-16.md)，素材是前两份 checkpoint 的「发现但未修」。

## 1. 固定点

| 项 | 值 |
|---|---|
| 分支 | `csc/2026-09-14`（未 push） |
| 验证所用 SHA | **`eaee1a69b4939a3ac86e43a539dddb838d388f5a`**（C-014 提交） |
| 起点 | `243fc11`（T-032，报告 `checkpoint-2026-09-16.md`） |
| 本阶段提交 | 15 个（任务单登记 1 + C-001…C-014）；本报告随后单独提交为 `csc: C-015` |
| 验证输出归档 | [`checkpoint-verify-2026-09-16-claude.txt`](checkpoint-verify-2026-09-16-claude.txt) |

## 2. 全量离线验证：**六步全绿**

不连真实 Supabase / LiveKit / 模型；浏览器脚本跑在假 Supabase 上。

| 步骤 | 命令 | 退出码 | 结果 |
|---|---|---|---|
| V1 | `./scripts/verify.sh` | **0** | 141 文件 / 1530 用例；前后端 tsc；后端失败路径 41/41（16s） |
| V2 | `cd backend && npm run test:local` | **0** | 340 / 340（14s） |
| V3 | `node scripts/check-sqlite-native.mjs` | **0** | ABI 137，sqlite 3.53.1 |
| V4 | 构建到 scratchpad + `check-dist-assets.mjs` | **0** | 42 处本地资源引用全部存在 |
| V5 | `npm run test:regression` | **0** | 54/44/51/24/26 —— 五个脚本全过（71s） |
| V6 | `npm run verify:ui-flows` | **0** | 13 个脚本：47/16/15/100/60/74/18/27/65/24/14/16/20（1544s） |

**这是本仓库第一次「全量离线验证整体全绿」**：上一次 checkpoint（T-032）时 V5 停在
`verify-rooms-render` 50/51，V6 从未整链跑完。

## 3. 本阶段做了什么

| 任务 | 提交 | 性质 | 结果 |
|---|---|---|---|
| C-001 | `ffe8122` | 修（界面回归） | 讲道室面板抽组件时标题被改成「讲道大纲」、丢了「仅自己可见」；恢复原文，test:regression 整链转绿 |
| C-002 | `d10032e` | 修（错误归类） | 429 / 408 曾被说成「服务端不接受这次提交，请检查内容」且不可重试；新增 `rate-limited` / `timeout` |
| C-003 | `15f808c` | 修（错误归类） | 公告服务 2xx 后 body 读不出报「连不上服务器」→ server-error |
| C-004 | `651c17c` | 修（分类 + 健壮性） | `classifyVoiceError` 认 `DOMException.name`（Firefox 拒绝麦克风不再显示「连接失败」）；任何输入不再自身抛错 |
| C-005 | `f06dbce` | 修（界面出路） | 历次祷告会失败态：按原因说明、可重新加载、「加载更早」失败有提示 |
| C-006 | `e8d8531` | 修（如实） | 未配置后端时代祷墙不再断言「还没有人分享代祷」 |
| C-007 | `a6f32c7` | 修（realtime 语义） | roomStream 先订阅再读游标与续传，窗口期事件不丢；close 清理提前注册 |
| C-008 | `2db2757` | 修（重连） | 成员资格被撤销 / 403 / 404 后停止无限重连并通知面板 |
| C-009 | `2ed40eb` | 修（仓库卫生） | `.gitignore` 行内注释使 `.tmp-shots/` 规则从未生效 |
| C-010 | `4654009` | 修（错误归类） | 五个服务共 25 个函数：2xx 后出错归 server-error |
| C-011 | `e0b8651` | 修（触控） | 课程页「查看全部」与分类 chip 热区各自达到 44，ui-flows 首次整链通过 |
| C-012 | `87ca89a` | 文档 | CURRENT_STATE 验证脚本一节对齐实测（140→141 文件 / 1524→1530 用例、后端 340） |
| C-013 | `101168c` | 修（如实） | 好友申请取不到时不再说「暂无」，改为带原因返回并给重新加载 |
| C-014 | `eaee1a6` | 修（卡死） | AI 客服 12s 超时后落回 FAQ 并标明降级，不再永久禁用发送 |

每条都先写复现测试（修前为红），一条一个提交，提交前 `scripts/verify.sh` 必须退出 0。

## 4. 工作区状态

15 项用户未提交改动仍与 `uncommitted-2026-09-15.md` 一致、原样未动
（`gradle-wrapper.properties` 仍为 8.9）。C-009 之后 `.tmp-shots/` 被正确忽略，不再出现在 `git status`，
目录里 67 个文件一个没删。本次归档文件随本报告提交。

## 4.5 收尾：C-015 之后又做了四条，并重跑了一次全量

`C-015` 的报告截止到 C-014。之后任务单里剩下的四条也做完了：

| 任务 | 提交 | 结果 |
|---|---|---|
| C-016 | `1ac972e` | 校友动态取不到时说清是「这次没取到」并给重新加载，不再说「后端还没接通」 |
| C-017 | `b47a229` | `verify:ui-flows` 改为并行 runner：**1544s → 539s**，且不再一条红就截断后面的 |
| C-018 | `21708cd` | 学习进度这趟没取到时在课程页说明「显示的是本机那份，可能比账号里的旧」并可重取 |
| C-013 的剩余 | —— | 拆出的 C-016 / C-018 即上面两条，任务单已清空 |

收尾在 **`21708cd3174b6b1d3e858776537665d74daeaf7e`** 上重跑同样六步，**仍然全部退出 0**
（归档：[`checkpoint-verify-2026-09-16-claude-final.txt`](checkpoint-verify-2026-09-16-claude-final.txt)）：
V1 `verify.sh` 144 文件 / 1540 用例 · V2 后端 340 · V3 sqlite 自检 · V4 构建 + 产物 42 处 ·
V5 `test:regression` 54/44/51/24/26（80s）· V6 `verify:ui-flows` 13/13（539s）。

本阶段共 19 个提交（任务单登记 1 + C-001…C-018）。四个服务契约在这一轮里改成了「带原因返回」
（`listPosts` · `listIncoming` / `listOutgoing` · `listMyProgress`），受影响的旧测试只更新了**夹具与类型**，断言一条没动。

## 5. 待办与待决

任务单里仍开着两条（下一轮继续）：

- **C-016**：`postsService.listPosts`（校友动态，牵涉现有示例内容标注机制）与
  `coursesService.listMyProgress`（失败时进度显示为空）—— 与 C-013 同类。
- **C-017**（本报告新增）：`verify:ui-flows` 单次 26 分钟，建议评估并行或按改动范围裁剪。

需要 Enos 决定的事没有变化：工作区 wrapper 8.9 的去留、是否安装 Android SDK / JDK 21 / Xcode、
真机验收所需账号与凭据（见 `device-acceptance-prereqs-2026-09-16.md` §3）。
Luna 恢复后可复核本阶段任务单，并入 `CSC_AUTONOMOUS_QUEUE.md` 或废弃。
