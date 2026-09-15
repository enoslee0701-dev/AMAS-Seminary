# 未提交用户改动清单 · checkpoint 前盘点（T-015）

- 盘点时间：2026-09-15，分支 `csc/2026-09-14`，HEAD `e5c051a`（T-014）
- 范围：`git status --porcelain=v1` 在本 worktree 中列出的全部条目
- **本任务只记录，没有提交、暂存、还原、删除或清理其中任何一项。**
- 复查命令：`git status --porcelain=v1`；逐文件内容差异：`git diff --numstat`

## 1. 已跟踪文件的修改（11 项）

| 路径 | 状态 | HEAD → 工作区大小 | 工作区 mtime | 内容 / 来源 | checkpoint 注意 |
|---|---|---|---|---|---|
| `CLAUDE.md` | ` M` | 2268 → 2435 字节（+5 −2 行） | 2026-09-14 13:32 | 「回复风格」改成「回复风格 / 不停机」四条（Enos 所有） | 由 Enos 决定是否入库 |
| `android/gradle/wrapper/gradle-wrapper.properties` | ` M` | 253 → 280 字节（+2 −1 行） | 2026-09-15 09:35 | `gradle-8.14.3-all` → `gradle-8.9-bin`，首行多出 wrapper 任务生成的时间注释；本次会话开工时注释是 09-12 22:28，09:35 又被改写过一次 | **与 AGP 8.13.0 不兼容**：实跑报 `Minimum supported Gradle version is 8.13. Current version is 8.9.`（见 T-012）。不建议随 checkpoint 入库，需决定保留还是丢弃 |
| `screenshots/phase5/history-list.png` | ` M` | 31596 → 31616 | 2026-09-12 18:26 | 二进制截图，与 HEAD 不同 | 用户证据截图；由提交人确认是否为要保留的新版 |
| `screenshots/phase5/summary-top.png` | ` M` | 140180 → 140233 | 2026-09-12 18:26 | 同上 | 同上 |
| `screenshots/rooms/交通室.png` | ` M` | 27542 → 28346 | 2026-09-12 20:41 | 同上 | 同上 |
| `screenshots/rooms/祷告室.png` | ` M` | 77304 → 77308 | 2026-09-12 20:41 | 同上 | 同上 |
| `screenshots/rooms/讲道室.png` | ` M` | 43694 → 44166 | 2026-09-12 20:41 | 同上 | 同上 |
| `screenshots/rooms/读经室-presence-failure.png` | ` M` | 66309 → 67111 | 2026-09-12 20:41 | 同上 | 同上 |
| `screenshots/rooms/读经室.png` | ` M` | 65639 → 66057 | 2026-09-12 20:41 | 同上 | 同上 |
| `screenshots/rooms/赞美室.png` | ` M` | 32217 → 33062 | 2026-09-12 20:41 | 同上 | 同上 |
| `tests/services/__snapshots__/christianProfileScoring.test.ts.snap` | ` M` | 1050 → 1050 | 2026-09-12 18:26 | **内容无差异**：`git diff` 为空、索引与工作区均为 LF；状态只因 `core.autocrlf=true` 下的索引标记而显示为修改 | 无内容差异可提交 |

`screenshots/` 下这 8 张图最后一次入库是 `78985e5`（2026-09-07）。本次会话内的回归运行
（T-009 的 `npm run test:regression`）没有写这些文件 —— 截图助手 `scripts/helpers/shot-dir.mjs`
把产物写进 `.tmp-shots/<域>/<时间>-<pid>/`，这 8 个文件的 mtime 仍停在 2026-09-12。

## 2. 未跟踪（4 项，均未被 `.gitignore` 覆盖）

| 路径 | 内容 | 大小 / 数量 | mtime | checkpoint 注意 |
|---|---|---|---|---|
| `.claude/` | `settings.json`（Stop 钩子，调用 `scripts/csc-continue.sh`）、`settings.local.json`、`settings.local.json.bak-mac-takeover-20260912` | 161 / 10636 / 10636 字节 | 09-14 13:32 / 09-12 18:26 / 09-12 18:26 | 本机工具配置；`.bak` 与 `settings.local.json` 逐字节相同（`cmp`）；按惯例不入库，本清单未读取其内容 |
| `.tmp-shots/` | 回归截图产物：rooms 3 次运行、phase5 2 次运行 | 28 个 png，2.1 MB | 09-12 22:35 … 09-14 13:40 | 可再生的验证产物，不是用户证据；建议加入 `.gitignore`（改动需复核，未做） |
| `docs/reports/` | `2026-09-11-1134-db-13c-realtime-cutover-sqlite-write-floor-report.md`、`2026-09-11-1253-discover-exit-nav-sync-交付报告.md`、`latest.md` | 4406 / 4124 / 4124 字节 | 09-12 18:26 | 交付报告；`latest.md` 与 1253 那份逐字节相同（`cmp`） |
| `scripts/csc-continue.sh` | Stop 钩子脚本：队列还有 GREEN/YELLOW 未完成时阻止停机 | 722 字节 | 09-14 13:32 | 与 `.claude/settings.json` 配套，二者应一起决定 |

## 3. 已被 CSC 提交带走的非 CSC 改动（如实披露）

- `CSC_AUTONOMOUS_QUEUE.md`：Luna 追加的 T-009…T-016 八行、以及 T-007 行尾的
  「已获 Enos 批准 rebuild better-sqlite3」原本是未提交改动，随 `b3905ae`（T-009）一并入库
  （同一提交里 CSC 只把 T-009 改成 `[x]`）。
- 同一文件里 Luna 后来追加的 T-017…T-024 八行，随 `8d1861b`（T-013）入库
  （该提交里 CSC 只把 T-013 改成 `[x]`）。其余任务提交只改状态位。
- 除此之外，T-009…T-014 的提交都只包含 CSC 自己新增 / 修改的文件；§1 的 11 项与
  `.claude/`、`docs/reports/`、`scripts/csc-continue.sh` 未被 CSC 改动。
- `.tmp-shots/rooms/2026-09-14T06-39-24-912Z-57268/`（6 张）是 CSC 在 T-009 跑
  `npm run test:regression` 时新增的；`.tmp-shots/` 里其余 22 张早于本次会话。
- T-012 用 Gradle 核对时生成了 `android/.gradle/` 与 `android/build/reports/problems/`，
  二者被 `.gitignore` 覆盖，不出现在 `git status` 中。

## 4. 更正

T-009 在 `PROJECT_STATE.md` 里写了「test:regression 会重写 screenshots/ 下的 png，本次被新截图覆盖」。
**这句不对**：见 §1 末段，那次运行写的是 `.tmp-shots/rooms/2026-09-14T06-39-24-912Z-57268/`。
