# Checkpoint · 2026-11-05（Claude 自拟计划 P-01…P-07）

分支 `csc/2026-11-05`（自 `csc/2026-10-26` 切出），未 push。计划见 `claude-plan-2026-11-05.md`。

## 完成

| ID | 内容 | 标记 | commit |
|---|---|---|---|
| P-01 | #5 四间房成员只显示一处，名单入口挪到成员卡 | GREEN | 4470122 |
| P-02 | #10 / B-1 加入房间即下发语音可用性 | GREEN | 7c00ebc |
| P-03 | #9 切走或关闭页面时立刻清在线（不改 TTL） | GREEN | 9e8f042 |
| P-04a | #43（新发现）代祷墙署名显示 uuid → 服务端解析 authorName | GREEN | 400dbcd |
| P-04 | P1-3 交通室分享墙（复用 prayer_shares，不改表名） | YELLOW | a3edbec |
| P-05 | #42 Gemini Live WS 接受用户 Supabase token | RED-已授权 | 8d2409e |
| P-06 | DBR-18 祷告会创建幂等（确定性 id，不改 schema） | YELLOW | 082fa7f |
| P-07a | #41 讲道室指南不再承诺没有入口的录音 | GREEN | b7fe181 |
| P-07b | 「重试加载课程目录」热区 97×31 → ≥44px（UI 回归查出，09-14 起既有） | GREEN | （本提交） |

每项都先写复现测试（修前红），细节见 PROJECT_STATE.md 对应行。

## 需要复核的取舍

1. **P-04**：交通室复用祷告室的分享表与「代祷」回应（按钮写「为此代祷」）。若想要别的回应语义（如「感恩」），要么改文案，要么另开字段。
2. **P-05**：用户 token 走 `?token=`，可能进反向代理访问日志。浏览器 WS 设不了 Authorization 头，这是常见取舍；若要避免，可改用 Sec-WebSocket-Protocol 传递。
3. **P-06**：没走 D-24 原定的迁移方案。测试替身假 Supabase 补了主键冲突模拟（与 PostgREST 一致），这是测试基础设施的改动。

## 验证（HEAD 上实跑）

| 项 | 结果 |
|---|---|
| `bash scripts/verify.sh` | 退出 0：155 文件 1598 用例 |
| `npm --prefix backend run test:local` | 347/347 |
| `npm run test:regression` | 退出 0：54 / 44 / 51 / 24 / 26 |
| `npm run verify:ui-flows`（本机原样） | 13 个脚本中 9 个通过；4 个失败，见下 |
| 上述 4 个在 `VITE_API_BASE_URL=` 下重跑 | chat-composer 65/65 · cooperation-identity 16/16 · course-flow 74/74 · touch-targets 100/100 |

**UI 回归的环境依赖**：这 4 个脚本假设前端没配后端（离线横幅、「确定没送出」的文案分支），
而本机 `.env.local` 配了指向本地后端的 `VITE_API_BASE_URL`、后端又没起 —— 于是
`ERR_CONNECTION_REFUSED` 与「前提：无后端时离线横幅出现」失败。这不是代码回归。
**已处理（P-08，Enos 2026-11-05 授权改 scripts/*）**：runner 给子进程显式置空 `VITE_API_BASE_URL`。
之后原样 `npm run verify:ui-flows`：13/13 脚本全部通过。另：第一次跑与 `test:regression` 并发，结果不作数，已单独重跑。

## 仍未做（原因）

| 项 | 原因 |
|---|---|
| #41 讲道录音入口 | 多人房间里录音涉及他人知情同意 —— 人的决定 |
| #6 内置房间 moderator | 「绝不自动指派任何人」 |
| P2 赞美室音频 | 版权 / 托管 |
| Phase 4B 语音、真机、AUTH 真实环境、#17 迁移映射 | 需要真机与凭据 |
| RB-27、#13 / DBR-*、#26 | 数据库迁移 |
| #7 重写 git 历史 | 需要 force push |
| #29 ui-flows 进 CI | job 已在 ci.yml，随合入主线生效，由人裁定 |
