# checkpoint 前检查报告 · 2026-09-15（T-024）

## 1. 固定点

| 项 | 值 |
|---|---|
| 分支 | `csc/2026-09-14`（未 push） |
| 验证所用 SHA | **`6de2fb0fe5d925a1204da26cbe4813ff40b2049f`**（T-023 提交） |
| 本阶段起点 | `e7809db`（T-008，上一阶段 checkpoint） |
| 本阶段提交数 | 16（T-009…T-023，另有 T-016 一次更正提交）；本报告随后单独提交为 `csc: T-024` |
| 全量验证 | `scripts/verify.sh` **exit=0**，耗时 13s |
| 验证输出归档 | [`checkpoint-verify-2026-09-15.txt`](checkpoint-verify-2026-09-15.txt)（含 SHA、开始时间、完整输出、`exit=`） |

verify.sh 三步的结果：Java 步无 `pom.xml` 跳过；HTML 内联脚本语法通过；
`scripts/regress.sh`（前端 tsc、后端 tsc、后端失败路径 28/28）`REGRESS OK`；`npm test` **131 个测试文件 / 1447 个用例全部通过**。

## 2. 本阶段任务状态

| 任务 | 级别 | 状态 | 提交 | 结果 |
|---|---|---|---|---|
| T-009 | GREEN | ✅ | `b3905ae` | better-sqlite3 在 Node 24 下可加载；`node scripts/check-sqlite-native.mjs`（只开 `:memory:`） |
| T-010 | GREEN | ✅ | `f846b18` | 数据库打不开时抛 `DbOpenError`（文件 / 错误码 / 提示）；修前 3 红 |
| T-011 | GREEN | ✅ | `fc2d4b2` | realtime 恢复分支日志脱敏；修前 8 红；静态检查登记全部 catch |
| T-012 | YELLOW | ✅ | `75d77a5` | Android 文档补 macOS 一节；工作区 wrapper 8.9 与 AGP 8.13.0 不兼容（未动） |
| T-013 | GREEN | ✅ | `8d1861b` | `classifyVoiceError` 输入边界 21 条 |
| T-014 | GREEN | ✅ | `e5c051a` | 交接记录 areas 含 null 时 App 冷启动白屏；修前 5 红 |
| T-015 | YELLOW | ✅ | `1cb8b23` | 未提交用户改动清单（15 项，只记录） |
| T-016 | GREEN | ✅ | `06b1532` · `d84f57e` | 受影响范围最小验证 6 步全 0；更正队列补货记录 |
| T-017 | GREEN | ✅ | `dbf66f3` | API 错误归一化边界 29 条 |
| T-018 | GREEN | ✅ | `023fedd` | 代祷墙读失败不再断言空墙，补失败提示与重试；修前 6 红 |
| T-019 | GREEN | ✅ | `ca77275` | 后端 `tsc --noEmit` exit 0（日志只写本地） |
| T-020 | YELLOW | ✅ | `156b7f1` | realtime 重连游标 3 条有界复现；修复重复建连 / 泄漏 / 卡死无看门狗 |
| T-021 | GREEN | ✅ | `539d643` | 产物资源引用检查；删掉指向不存在文件的 `/index.css` |
| T-022 | GREEN | ✅ | `b08230b` | production 配置缺失启动提示的真实进程回归（占位配置） |
| T-023 | YELLOW | ✅ | `6de2fb0` | 移动端前置条件报告；README 改正「iOS 用 Pod」 |
| T-024 | GREEN | ✅ | 本报告 | —— |

YELLOW 四项（T-012、T-015、T-020、T-023）待 Luna 复核。

## 3. 工作区状态（验证时）

与 T-015 清单一致，**15 项用户未提交改动原样未动**（11 项已跟踪修改 + `.claude/`、`.tmp-shots/`、`docs/reports/`、`scripts/csc-continue.sh`）。
其中 `android/gradle/wrapper/gradle-wrapper.properties` 仍是 `gradle-8.9-bin`。明细见 [`uncommitted-2026-09-15.md`](uncommitted-2026-09-15.md)。
验证时唯一多出来的是本次归档文件 `docs/csc/checkpoint-verify-2026-09-15.txt`，随本报告提交。

## 4. 需要人决定的事（BLOCKED.md 中仍开着）

| 条目 | 需要谁做什么 |
|---|---|
| 队列只剩 T-024 | Luna 补新任务 |
| 工作区 wrapper 8.9 | Enos / Luna 决定保留还是丢弃（实跑已证实与 AGP 8.13.0 不兼容） |
| 本机缺 Xcode、Android SDK、JDK 21 | Enos 决定是否安装 |
| T-005 better-sqlite3 ABI | **实际已解决**（09-14 13:29 rebuild，T-009 核实），可由 Luna 标 `[已解决]` |
| 两条旧 QUEUE 条目（09-14 队列清空、09-15「只剩 T-016」及其更正） | 已不成立，可删除 |

## 5. NOT_RUN / 已知未解决

- **`npm run test:regression`**：本阶段只在 T-009 跑过一次，`verify-rooms-render.mjs` 50/51（「讲道室：专属内容出现『讲章』」），未处理、未重跑。
- 后端 `npm run test:external`（需要真实 Supabase）：未跑。
- iOS / Android 原生构建、真机、真实多人房间：本机不具备条件，未跑。

## 6. 发现但未修（留给后续任务）

| 来源 | 问题 |
|---|---|
| T-013 | `classifyVoiceError(Object.create(null))` 自身抛 TypeError；Firefox 拒绝麦克风（`DOMException.name=NotAllowedError`、message 无关键词）被归为「连接失败」 |
| T-017 | 后端限流返回的 429（及 408）被归为 `rejected` →「请检查内容后再提交」且不可重试；200 但 body 不是合法 JSON 时被报成「连不上服务器」 |
| T-018 | 未配置后端时代祷墙仍显示「还没有人分享代祷」 |
| T-020 | 服务端 `roomStream` 在 ready / 续传之后才订阅，其间事件该连接收不到（界：面板 10s 轮询）；membership 被撤销后客户端无限退避重连 |
| T-012 / T-023 | `android/gradlew` 无可执行位且被 autocrlf 转成 CRLF；`@capacitor/core`、`android` 8.5.1 与 `cli`、`ios` 8.3.1 版本不齐；`.tmp-shots/` 未被 .gitignore 覆盖 |
