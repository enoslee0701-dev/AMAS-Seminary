# Claude 自拟任务单（Luna 不可用期间）

- 起因：2026-09-16 Luna（GPT）额度用尽，Enos 授权 Claude 按自己的工作方向继续推进，期间不回应。
- 边界：`CSC_AUTONOMOUS_QUEUE.md` 仍归 Luna，Claude 不往里加任务；本清单由 Claude 维护，Luna 恢复后可复核、并入或废弃。
- 规则照 CLAUDE.md：GREEN 直接做；YELLOW 做并在 PROJECT_STATE.md 标 `[YELLOW]`；RED 与需要 Enos 决定的事不做；每个任务一个 commit（`csc: C-xxx …`），`scripts/verify.sh` 通过才算完成；修 bug 先写复现测试；不 push。
- 素材：`checkpoint-2026-09-15.md` §6 与 `checkpoint-2026-09-16.md` §6 的「发现但未修」。

## 任务

- [x] C-001 | GREEN | 查清 `verify-rooms-render.mjs`「讲道室：专属内容出现『讲章』」失败（50/51）：是界面回归还是检查过时，按结论修 | 验收：该脚本全过，test:regression 能跑到最后一个脚本
- [x] C-002 | GREEN | 429 / 408 被归为 rejected（「请检查内容」且不可重试）→ 如实归类并可重试 | 验收：复现测试先红后绿，现有分类测试不改断言
- [x] C-003 | GREEN | 公告服务 200 但 body 不是合法 JSON 时报「连不上服务器」→ 归为 server-error | 验收：复现测试先红后绿
- [x] C-004 | GREEN | `classifyVoiceError`：`Object.create(null)` 入参自身抛错；`DOMException.name` 为 NotAllowedError / NotFoundError 而 message 无关键词时分错 | 验收：复现测试先红后绿，T-013 边界测试不改断言
- [x] C-005 | GREEN | 历次祷告会：失败状态无重试入口、403 也说「请稍后再试」、「加载更早」失败无提示 | 验收：UI 回归先红后绿
- [x] C-006 | GREEN | 未配置后端时代祷墙仍断言「还没有人分享代祷」 | 验收：UI 回归先红后绿
- [x] C-007 | YELLOW | 服务端 `roomStream` 在 ready / 续传之后才订阅，窗口内事件该连接收不到 → 先订阅并缓冲 | 验收：静态顺序检查先红后绿 + 追赶投递单元测试；test:regression 不回退（原拟用 harness `delayTable`，但它按表生效会同时拖慢 250ms 轮询器，做不出确定性窗口）
- [x] C-008 | GREEN | 客户端收到 `closed { membership_revoked }` 或 403 后无限退避重连 → 停止重连并交给面板 | 验收：复现测试先红后绿，不改服务端鉴权
- [x] C-009 | YELLOW | `.tmp-shots/`（回归截图产物）未被 .gitignore 覆盖 | 验收：`git check-ignore` 命中，已有文件不删除
- [x] C-010 | GREEN | 与 C-003 同类：libraryService / coursesService / postsService / friendsService / imageUploadService 在 2xx 之后出错也报 network | 验收：逐服务复现测试先红后绿，原有写入失败测试不改断言
- [x] C-011 | GREEN | `npm run verify:ui-flows` 在 verify-touch-targets 停住：课程页「查看全部 67 门」79×38，低于 44 触控下限（已确认与 C-010 无关，HEAD 上同样失败）| 验收：该脚本 100/100，ui-flows 整链跑完

## 第二批（C-001…C-011 完成后自拟）

- [x] C-012 | GREEN | `docs/project-memory/CURRENT_STATE.md`「验证脚本」一节又对不上：测试计数（实测 140 文件 / 1524 用例）、后端 test:local（340）、test:regression 与 verify:ui-flows 现已整链通过 | 验收：文档数字可由一条本地命令复核，不把未跑的写成跑绿
- [x] C-013 | GREEN | 失败与空分不清（好友申请两栏）：listIncoming / listOutgoing 失败返回空集合 → 改为带原因返回，弹窗区分「没问到」与「确实没有」 | 验收：复现测试先红后绿
- [x] C-016 | GREEN | 校友动态：listPosts 改为带原因返回，界面区分「没问到」与「服务端答复了空」 | 验收：复现测试先红后绿
- [x] C-018 | GREEN | coursesService.listMyProgress 失败时返回 {}：本机缓存兜底、数据不假但可能旧，界面没说这次没同步上 | 验收：想清口径后再动，复现测试先红后绿
- [x] C-014 | GREEN | AI 客服 `getSupportReply` 没有超时：模型或后端卡住时 busy 永久为真，发送按钮一直禁用 | 验收：复现测试先红后绿，超时后落回 FAQ 并标明降级
- [x] C-015 | GREEN | 本阶段 checkpoint：固定 SHA 上跑 verify.sh + 后端 test:local + test:regression + verify:ui-flows，归档退出码并写报告 | 验收：verify.sh 退出 0，报告列出固定 SHA 与各步退出码
- [x] C-017 | GREEN | `npm run verify:ui-flows` 单次 26 分钟（13 个脚本串联起 13 次 vite dev + Chrome）| 验收：评估并行或按改动范围裁剪，给出方案与实测耗时，不削弱覆盖

## 不做（需 Enos 决定或属 RED）

- 工作区 wrapper 8.9 去留；安装 Android SDK / JDK 21 / Xcode；真机验收所需的任何账号与凭据
- `gradlew` 可执行位与 `.gitattributes`（改仓库属性，影响所有 checkout）；Capacitor 包版本对齐（装依赖）；wrapper `distributionSha256Sum`（需联网取校验和）

## iOS（2026-09-16，Mac 无 Xcode）

- [x] C-019 | GREEN | `cap sync ios` 暴露的两处原生缺口：Package.swift 漏 `@capacitor/app`（iOS recovery 深链所依赖）、Info.plist 未注册 `amas-seminary` scheme | 验收：静态检查先红后绿，plutil -lint 通过
- [x] C-020 | YELLOW | `@capacitor/core@8.5.1` 与 `@capacitor/ios@8.3.1` 版本不齐（cap sync 每次都警告）| 验收：需装依赖，等 Enos 决定
- [x] C-021 | GREEN | iOS 原生壳（html.native-shell）那条 CSS 分支从没人验过：浏览器里永远不加这个类 | 验收：新脚本实测布局，退出码即结论
- [x] C-022 | GREEN | C-021 只覆盖首屏：没有登录态就进不到内页的 pt-safe-top 头部 | 验收：用 verify-phase5 那套假 Supabase 会话进内页后再量一次
- [x] C-023 | GREEN | Xcode 27 装好后把模拟器构建固化成脚本（npm run verify:ios-sim），并断言产物里的 scheme / 插件 / web 资源 | 验收：8/8 PASS，无运行时时如实 SKIP
- [x] C-024 | YELLOW | iOS 26+ SDK 要求采用 UIScene 生命周期，否则启动即被 SIGTRAP：本工程还是老 AppDelegate 模板，App 装进模拟器后闪退 | 验收：官方 migrate-uiscene 迁移后真启动并截图，脚本加「进程仍存活」断言
