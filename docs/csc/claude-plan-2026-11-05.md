# 工程计划 · 2026-11-05（Claude 自拟）

授权：Enos 2026-11-05「自动化工作，修复、完善所有内容和功能，自行出计划逐步进行」。
分支 `csc/2026-11-05`，每项一个 commit，不 push。规则照 CLAUDE.md / EXECUTOR.md：
修 bug 先写复现测试，每项过 `scripts/verify.sh`，进度写 PROJECT_STATE.md。

依据：docs/project-memory/OPEN_ISSUES.md、DEVELOPMENT_ROADMAP.md 当前未关闭条目。

## A · 本地即可闭环（GREEN）

| ID | 内容 | 来源 | 我的取舍 |
|---|---|---|---|
| P-01 | 读经室等四间房成员显示重复：顶栏药丸与成员卡片同一份 presence | #5 | 照祷告室先例：有成员卡片的房间不再显示顶栏药丸 |
| P-02 | 房间初始化即下发 `voiceCapability: { available }`，不再「点了才 503」 | #10 | 只表达 available，不泄露供应商 / 配置 |
| P-03 | 关 App 后最多 45s 才离线 | #9 | 不改 TTL；页面隐藏 / 关闭时主动发离开（若尚无） |

## B · 功能补全（按路线图建议方案，标 YELLOW 供复核）

| ID | 内容 | 来源 | 我的取舍 |
|---|---|---|---|
| P-04 | 交通室分享墙 | P1-3 | 选**复用 `prayer_shares` / `prayer_intercessions`**（路线图「不建平行表」，且不改表名 → 不动线上数据）；匿名、举报、隐藏、软删除沿用 |

## C · 认证相关（CLAUDE.md 列为 RED；本次经 Enos 明确授权，只改本地代码，标 `[RED-已授权]` 待复核）

| ID | 内容 | 来源 | 我的取舍 |
|---|---|---|---|
| P-05 | Gemini Live WS 生产配 APP_SECRET 后前端必 401 | #42 | WS 额外接受用户 Supabase access token（复用 requireAuth 同一套解析）；APP_SECRET 路径保留给服务调用方 |

## D · 先评估，能做纯代码部分就做，涉及迁移则停

| ID | 内容 | 来源 |
|---|---|---|
| P-06 | 祷告会创建幂等（client_request_id） | DBR-18（D-24 已批准）。若必须新增 `.sql` 迁移 → 写好迁移与代码但**不应用**，NEED_ENOS |

## 不做（写明原因）

| 项 | 原因 |
|---|---|
| #41 讲道录音入口 | 多人房间里录音涉及在场他人的知情同意，且与 ARCHITECTURE_RULES §14 冲突 —— 是人的决定 |
| #6 内置房间 moderator | 文档铁律「绝不自动指派任何人」 |
| P2 赞美室音频 | 诗歌版权 / 托管，法务问题 |
| Phase 4B 实时语音、iOS/Android 真机、AUTH 真实环境验证、迁移映射 #17 | 需要真机与凭据 |
| RB-27 删 refresh_jti 表、#13 / DBR-* 数据债、#26 存储布局 | 数据库迁移，规则要求停下 |
| #7 重写 git 历史 | 需要 force push，禁止 |
| #11 录音与实时语音边界 | 随 #41 一起由人定 |

## 收尾
P-07：更新 OPEN_ISSUES / CURRENT_STATE，全量离线验证，写 checkpoint。
