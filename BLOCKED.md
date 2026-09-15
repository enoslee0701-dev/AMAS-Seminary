# BLOCKED.md — 需要 Enos / Luna 介入的事项
（Claude 追加，处理完由 Luna 删除或标 `[已解决]`）

格式：
- [ ] <任务ID> | <级别 RED/YELLOW/UNCLEAR> | <一句话问题> | <需要谁做什么> | <时间>
- [ ] T-005 | YELLOW | 后端测试套与 npm run test:regression 起不来：better-sqlite3 原生模块按旧 Node ABI 编译（NODE_MODULE_VERSION 127 vs 137，ERR_DLOPEN_FAILED） | 需 Enos 批准执行 `npm rebuild better-sqlite3`（涉及装/重编依赖），在那之前这两条只能记 NOT_RUN | 2026-09-14
- [ ] QUEUE | UNCLEAR | CSC_AUTONOMOUS_QUEUE.md 的 T-001…T-008 已全部完成，队列清空 | 需 Luna 补新任务 | 2026-09-14
- [ ] QUEUE | UNCLEAR | CSC_AUTONOMOUS_QUEUE.md 完成 T-015 后只剩 T-016 一条未完成（少于 2 条） | 需 Luna 补新任务；Claude 继续做 T-016 | 2026-09-15
- [ ] T-012/T-015 | YELLOW | 工作区 android/gradle/wrapper/gradle-wrapper.properties 被改成 gradle-8.9-bin（未提交，09-15 09:35 改写），实跑报「Minimum supported Gradle version is 8.13」 | 需 Enos/Luna 决定保留还是丢弃该改动；CSC 未动它 | 2026-09-15
- [ ] QUEUE | 更正 | 上面「完成 T-015 后只剩 T-016 一条」一条不成立：Luna 已补 T-017…T-024（随 8d1861b 入库），无需补货，可直接删除该条 | Luna | 2026-09-15
- [ ] QUEUE | UNCLEAR | 完成 T-023 后队列只剩 T-024 一条未完成（少于 2 条） | 需 Luna 补新任务；Claude 继续做 T-024 | 2026-09-15
- [ ] T-023 | YELLOW | 本机缺完整 Xcode 与 Android SDK（JDK 也只有 25），iOS / Android 原生构建与真机验证只能记 NOT_RUN | 需 Enos 决定是否在本机安装 Xcode、Android SDK、JDK 21 | 2026-09-15
- [ ] QUEUE | UNCLEAR | T-009…T-024 已全部完成，队列清空（checkpoint 报告 docs/csc/checkpoint-2026-09-15.md） | 需 Luna 补新任务 | 2026-09-15
- [ ] QUEUE | UNCLEAR | 完成 T-031 后队列只剩 T-032 一条未完成（少于 2 条） | 需 Luna 补新任务；Claude 继续做 T-032 | 2026-09-16
- [ ] T-031 | UNCLEAR | 真机验收 9 项全部 NOT_RUN：缺真机、Supabase staging 凭据与测试账号、LiveKit 凭据、SMTP、Apple 账号/APNs key、本机构建工具 | 需 Enos 按 docs/csc/device-acceptance-prereqs-2026-09-16.md §3 提供或决定 | 2026-09-16
- [ ] QUEUE | UNCLEAR | T-025…T-032 已全部完成，队列清空（checkpoint 报告 docs/csc/checkpoint-2026-09-16.md；test:regression 仍有 rooms-render 50/51 未处理，建议立任务） | 需 Luna 补新任务 | 2026-09-16
