# BLOCKED.md — 需要 Enos / Luna 介入的事项
（Claude 追加，处理完由 Luna 删除或标 `[已解决]`）

格式：
- [ ] <任务ID> | <级别 RED/YELLOW/UNCLEAR> | <一句话问题> | <需要谁做什么> | <时间>
- [ ] T-005 | YELLOW | 后端测试套与 npm run test:regression 起不来：better-sqlite3 原生模块按旧 Node ABI 编译（NODE_MODULE_VERSION 127 vs 137，ERR_DLOPEN_FAILED） | 需 Enos 批准执行 `npm rebuild better-sqlite3`（涉及装/重编依赖），在那之前这两条只能记 NOT_RUN | 2026-09-14
- [ ] QUEUE | UNCLEAR | CSC_AUTONOMOUS_QUEUE.md 的 T-001…T-008 已全部完成，队列清空 | 需 Luna 补新任务 | 2026-09-14
