# CSC_AUTONOMOUS_QUEUE.md

- [x] T-001 | GREEN | 在仓库根目录安装 CSC 自主开发规则文件并设置 `scripts/verify.sh` 可执行 | 验收：`test -f CLAUDE.md && test -f BLOCKED.md && test -x scripts/verify.sh`
- [x] T-002 | GREEN | 创建或确认工作分支命名为 `csc/<YYYY-MM-DD>`，保留现有用户改动 | 验收：`git branch --show-current` 匹配 `^csc/[0-9]{4}-[0-9]{2}-[0-9]{2}$`
- [x] T-003 | GREEN | 运行仓库现有验证脚本并记录首轮结果 | 验收：`./scripts/verify.sh` 退出码为 0
- [x] T-004 | GREEN | 盘点首轮验证覆盖范围，补齐一个缺失的本地回归检查 | 验收：新增检查可独立运行且退出码为 0，并在提交中列出命令
- [x] T-005 | GREEN | 修复首个可本地复现的非 RED 验证失败 | 验收：对应复现命令先失败后通过，且未删除或跳过测试
- [x] T-006 | GREEN | 为已修复问题补充最小回归测试 | 验收：回归测试稳定通过并能在 `./scripts/verify.sh` 中执行
- [x] T-007 | GREEN | 审核仓库文档与运行说明，修正一处与当前行为不一致的说明 | 验收：文档改动可由一条本地检查命令验证 | 已获 Enos 批准 rebuild better-sqlite3
- [x] T-008 | GREEN | 完成当前阶段 checkpoint 提交并生成简短完成报告 | 验收：存在对应 `csc: T-008` commit，`git show --stat --oneline HEAD` 成功

- [x] T-009 | GREEN | 核对 better-sqlite3 本地原生模块加载与内存数据库最小读写 | 验收：node 最小脚本退出码为 0 且无真实数据
- [x] T-010 | GREEN | 为数据库连接失败路径补充可重复的本地错误回归检查 | 验收：模拟失败时返回明确错误且检查退出码为 0
- [x] T-011 | GREEN | 审核 realtime 恢复流程的日志字段与脱敏边界 | 验收：静态检查确认不输出凭据并覆盖恢复分支
- [ ] T-012 | YELLOW | 盘点 Android 构建说明与当前 Gradle wrapper 行为并修正文档 | 验收：文档命令可在本地解析并与 wrapper 版本一致
- [ ] T-013 | GREEN | 为一个现有服务函数补充输入边界测试 | 验收：新增测试独立运行通过且不改生产数据
- [ ] T-014 | GREEN | 检查 TypeScript 服务层的空值处理并修复一处可复现问题 | 验收：复现测试先失败后通过
- [ ] T-015 | YELLOW | 记录当前阶段 checkpoint 所需的未提交用户改动清单 | 验收：报告列出路径与状态，不执行提交或清理
- [ ] T-016 | GREEN | 运行一次受影响范围的最小验证并归档退出码 | 验收：命令退出码为 0 且报告路径存在
