# 队列 · AMAS App
分支: csc/2026-09-14

### T-001 · 在仓库根目录安装 CSC 自主开发规则文件并设置 `scripts/verify.sh` 可执行
状态: DONE
优先级: GREEN
验收标准:
  - `test -f CLAUDE.md && test -f BLOCKED.md && test -x scripts/verify.sh`

### T-002 · 创建或确认工作分支命名为 `csc/<YYYY-MM-DD>`，保留现有用户改动
状态: DONE
优先级: GREEN
验收标准:
  - `git branch --show-current` 匹配 `^csc/[0-9]{4}-[0-9]{2}-[0-9]{2}$`

### T-003 · 运行仓库现有验证脚本并记录首轮结果
状态: DONE
优先级: GREEN
验收标准:
  - `./scripts/verify.sh` 退出码为 0

### T-004 · 盘点首轮验证覆盖范围，补齐一个缺失的本地回归检查
状态: DONE
优先级: GREEN
验收标准:
  - 新增检查可独立运行且退出码为 0，并在提交中列出命令

### T-005 · 修复首个可本地复现的非 RED 验证失败
状态: DONE
优先级: GREEN
验收标准:
  - 对应复现命令先失败后通过，且未删除或跳过测试

### T-006 · 为已修复问题补充最小回归测试
状态: DONE
优先级: GREEN
验收标准:
  - 回归测试稳定通过并能在 `./scripts/verify.sh` 中执行

### T-007 · 审核仓库文档与运行说明，修正一处与当前行为不一致的说明
状态: DONE
优先级: GREEN
验收标准:
  - 文档改动可由一条本地检查命令验证
备注: 已获 Enos 批准 rebuild better-sqlite3

### T-008 · 完成当前阶段 checkpoint 提交并生成简短完成报告
状态: DONE
优先级: GREEN
验收标准:
  - 存在对应 `csc: T-008` commit，`git show --stat --oneline HEAD` 成功
作废: Luna 时期遗留

### T-009 · 核对 better-sqlite3 本地原生模块加载与内存数据库最小读写
状态: DONE
优先级: GREEN
验收标准:
  - node 最小脚本退出码为 0 且无真实数据

### T-010 · 为数据库连接失败路径补充可重复的本地错误回归检查
状态: DONE
优先级: GREEN
验收标准:
  - 模拟失败时返回明确错误且检查退出码为 0

### T-011 · 审核 realtime 恢复流程的日志字段与脱敏边界
状态: DONE
优先级: GREEN
验收标准:
  - 静态检查确认不输出凭据并覆盖恢复分支

### T-012 · 盘点 Android 构建说明与当前 Gradle wrapper 行为并修正文档
状态: DONE
优先级: YELLOW
验收标准:
  - 文档命令可在本地解析并与 wrapper 版本一致

### T-013 · 为一个现有服务函数补充输入边界测试
状态: DONE
优先级: GREEN
验收标准:
  - 新增测试独立运行通过且不改生产数据

### T-014 · 检查 TypeScript 服务层的空值处理并修复一处可复现问题
状态: DONE
优先级: GREEN
验收标准:
  - 复现测试先失败后通过

### T-015 · 记录当前阶段 checkpoint 所需的未提交用户改动清单
状态: DONE
优先级: YELLOW
验收标准:
  - 报告列出路径与状态，不执行提交或清理
作废: Luna 时期遗留

### T-016 · 运行一次受影响范围的最小验证并归档退出码
状态: DONE
优先级: GREEN
验收标准:
  - 命令退出码为 0 且报告路径存在
作废: Luna 时期遗留

### T-017 · 为 API 客户端错误归一化补充边界测试
状态: DONE
优先级: GREEN
验收标准:
  - 未知错误、超时和结构化错误各有本地用例且退出码为 0

### T-018 · 检查前端关键页面空状态与重试入口
状态: DONE
优先级: GREEN
验收标准:
  - 选定页面的静态检查覆盖空数据、错误和重试分支

### T-019 · 运行后端 TypeScript 类型检查并记录结果
状态: DONE
优先级: GREEN
验收标准:
  - 类型检查退出码为 0，报告仅写本地日志

### T-020 · 审核 realtime 客户端断线重连的游标边界
状态: DONE
优先级: YELLOW
验收标准:
  - 形成有界复现或明确记录 BLOCKED 原因，不改安全配置

### T-021 · 检查前端构建产物中的资源引用
状态: DONE
优先级: GREEN
验收标准:
  - 本地构建后资源引用无缺失且退出码为 0

### T-022 · 为配置缺失场景补充启动失败提示回归
状态: DONE
优先级: GREEN
验收标准:
  - 使用非秘密占位配置即可复现并通过

### T-023 · 盘点移动端构建前置条件与当前本机限制
状态: DONE
优先级: YELLOW
验收标准:
  - 只更新说明或报告，不执行真实设备发布

### T-024 · 运行阶段验证脚本并生成 checkpoint 前检查报告
状态: DONE
优先级: GREEN
验收标准:
  - verify.sh 退出码为 0，报告列出固定 SHA 与状态
作废: Luna 时期遗留

### T-025 · 为网络错误归一化补充离线边界测试
状态: DONE
优先级: GREEN
验收标准:
  - 超时、断网和结构化错误均有本地用例且退出码为 0

### T-026 · 检查 realtime 订阅清理与重复监听防护
状态: DONE
优先级: GREEN
验收标准:
  - 静态检查确认卸载路径只保留一个监听

### T-027 · 为空会话列表与加载失败补充 UI 回归
状态: DONE
优先级: GREEN
验收标准:
  - 两种状态均有稳定本地断言

### T-028 · 复核 Android 构建失败提示与 wrapper 依赖报告
状态: DONE
优先级: YELLOW
验收标准:
  - 只形成报告，不改用户未提交 wrapper

### T-029 · 审核配置缺失时的安全降级行为
状态: DONE
优先级: GREEN
验收标准:
  - 非秘密占位配置可复现并退出码为 0

### T-030 · 为消息发送重复点击补充回归检查
状态: DONE
优先级: GREEN
验收标准:
  - stub 请求计数保持为 1

### T-031 · 盘点真机验收前置依赖并记录 NOT_RUN 项
状态: DONE
优先级: YELLOW
验收标准:
  - 只更新报告，不执行发布或真实数据操作

### T-032 · 运行全量离线验证并生成 checkpoint 报告
状态: DONE
优先级: GREEN
验收标准:
  - verify.sh 退出码为 0，记录固定 SHA
作废: Luna 时期遗留

### T-033 · 可重复端到端接口验收:backend test:local 全量跑一遍并记录
状态: DONE
优先级: GREEN
验收标准:
  - `npm --prefix backend install && npm --prefix backend run test:local`,记录真实退出码
  - 340 项测试逐一核对通过/失败数,不得只看汇总行
风险边界: 只装依赖、跑既有测试,不碰生产库、不碰真实 Supabase/LiveKit 服务
完成: 2026-09-24 · VM 内 `npm --prefix backend install` 205 包/6秒装完(无需外网代理特殊处理)。
  `npm run test:local` 真实退出码1,340 项测试 338 pass / 2 fail(先写文件再取$?,未用tail管道)。
  失败的是 T-029(可选配置缺失时的安全降级)套件里的2条子用例,已定位到根因(不是随机抖动)——
  详见新增 T-034,不在本任务里顺手改。其余338项全部通过。
证据: logs/evidence/T-033.md

### T-034 · 【紧急/需要 Enos】backend/.env 里的真实 Supabase 凭据被 dotenv 自动加载,破坏了 T-029 配置缺失降级测试的隔离性
状态: REVIEW
优先级: RED(涉及真实凭据与安全相关的启动配置逻辑,不在自动执行范围内)
验收标准:
  - 复现:`npm --prefix backend run test:local` 里 src/test/config-missing-degradation.test.ts
    的2条子用例失败,断言期待启动日志说"IDENTITY: SUPABASE NOT CONFIGURED",实际却打出了
    真实 Supabase host 与"service-role key=SET"
  - 根因:src/config.ts 顶部 `import 'dotenv/config'`,进程启动时会自动读 backend/.env;
    测试用 `spawn()` 显式构造了一个**不含** SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY 的 env
    对象来模拟"没配置"场景,但 dotenv 默认不覆盖已有变量、只补齐缺失变量——于是它把
    backend/.env 里的真实值动态注入了那个本该"干净"的子进程,测试看到的就不再是
    "没配置"而是"配置了真实值",与它自己的断言背道而驰
  - 这大概率不是 VM 特有的问题:只要本机(包括 Enos 的真机)存在 backend/.env 且里面有真实
    Supabase 凭据(本地开发通常都会有),这个测试就会以同样方式失败——已如实标注为"疑似
    在任何机器上都可复现",不归为环境噪声
  - 需要 Enos 判断怎么处理(不是"哪个对就改哪个"的简单情况):
      · 测试本身要不要改成更彻底隔离(比如显式传 `SUPABASE_URL: ""` 之类的哨兵值覆盖,
        而不是依赖"不传就不会有值"这个被 dotenv 打破的假设)
      · 还是 config.ts 的 dotenv 加载策略需要调整(比如测试环境下不自动加载 .env)
      · 两种做法都可能牵扯到启动配置/凭据加载路径,风险边界上判定为 RED,不擅自改
风险边界: 绝不在证据、commit、日志里打印 .env 里的实际凭据值(已确认只记录"存在两个
  SUPABASE_* 变量"这个事实,没有抄录任何值);不修改 config.ts 或测试隔离逻辑;
  已确认 backend/.env、node_modules、backend/.tmp-test 均在 .gitignore 里,VM 内的
  npm install 与测试运行不会把任何凭据带入 git 历史
证据: logs/evidence/T-034.md
完成: 2026-10-26 · Enos 选定只改测试：spawn env 显式置空 13 个「应未配置」键挡住 dotenv，config.ts 未动；套件 6/6、backend 340/340、verify.sh 1552 绿 · 证据 logs/evidence/T-034.md
