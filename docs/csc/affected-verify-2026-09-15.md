# 受影响范围最小验证 · 退出码归档（T-016）

- 时间：2026-09-15，分支 `csc/2026-09-14`，基于 T-015 提交 `1cb8b23`
- 范围：本阶段 `e7809db..1cb8b23`（T-009…T-015）改动过的代码、脚本、测试与文档
- 原始输出：[`affected-verify-2026-09-15.txt`](affected-verify-2026-09-15.txt)（每步的命令、开始时间、完整输出、`exit=`）
- **总退出码：0**

## 改动 → 验证步骤

| 改动（任务） | 覆盖步骤 |
|---|---|
| `scripts/check-sqlite-native.mjs`（T-009） | S1、S4 |
| `backend/src/dbOpen.ts`、`db.ts`（T-010） | S3、S5（含会真实 spawn `db.ts` 的 db13a / issue26 两份旧测试） |
| `backend/src/realtime/logRedact.ts`、`roomEvents.ts`、`routes/roomStream.ts`（T-011） | S3、S4、S5（含 db13c realtime 两份旧测试） |
| `docs/ANDROID_BUILD_ENV.md`（T-012） | S4 |
| `tests/services/voiceErrorsBoundary.test.ts`（T-013） | S4 |
| `services/christianProfile/discoverHandoff.ts`（T-014） | S2、S4（含 discoverHandoff 两份旧测试） |
| `scripts/regress.sh`、`backend/package.json`（T-010/T-011） | S6 |
| `docs/csc/uncommitted-2026-09-15.md`、`CURRENT_STATE.md`（T-015/T-009） | 纯文档，无可执行检查 |

## 结果

| 步骤 | 命令 | 退出码 | 计数 |
|---|---|---|---|
| S1 | `node scripts/check-sqlite-native.mjs` | 0 | `SQLITE_NATIVE OK`，Node v24.19.0 / ABI 137，sqlite 3.53.1，rows=3 |
| S2 | `npx tsc --noEmit` | 0 | 前端类型检查 |
| S3 | `cd backend && npx tsc --noEmit` | 0 | 后端类型检查 |
| S4 | `npx vitest run` 7 个文件（见日志） | 0 | 7 文件 / 64 用例 |
| S5 | `cd backend && node node_modules/tsx/dist/cli.mjs --test --test-concurrency=1` 6 个文件（见日志） | 0 | 82 / 82 |
| S6 | `bash scripts/regress.sh` | 0 | 前后端 tsc + 后端失败路径 24 / 24，`REGRESS OK` |

## 不在本次范围内

- 全量门槛 `scripts/verify.sh` 已在 T-009…T-015 每个任务提交前各跑一次，均退出 0（最近一次：127 文件 / 1399 用例）。
- 真浏览器回归 `npm run test:regression` 未重跑：本阶段没有改房间渲染相关代码。T-009 附带跑过一次，
  `verify-rooms-render.mjs` 50/51（「讲道室：专属内容出现『讲章』」），该失败仍未处理。
- Android native build：本机无 Android SDK，NOT_RUN（见 T-012）。
