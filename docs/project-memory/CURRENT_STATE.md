# Current State

> **最后更新**：2026-09-10 · 依据 commit `88a908b` + 本轮 DB-12 closeout 提交的真实代码、**live staging 只读实测**与当轮实跑结果，非聊天记忆。
>
> **阶段已切换**：功能开发 → RELEASE READINESS。暂停新增产品功能。
> 完整就绪度审计见 `amas-website/docs/operations/RELEASE-READINESS-REPORT.md`。

---

> ### RB-01 数据库迁移进度（2026-09-10 更新 · live 实测）
>
> ```
> DB-0  ✅  数据库事实与目标设计
> DB-1  ✅  目标 schema 与迁移契约
> DB-2  ✅  只读数据预检（零写入）
> DB-3  ✅  PostgreSQL schema 实现（0023..0026）—— **已应用到 live staging**
> DB-3.5 ✅ PG 17.6 目标版本兼容闸门 —— DBR-22 CLOSED
> DB-4  ✅  CLOSED（此前的 PAUSED 已解除）
> DB-5  ✅  NO-OP / CLOSED
> DB-6  ✅  课程迁移 CLOSED
> DB-6.1 ✅ 课程引用完整性与世系收尾
> DB-7  ✅  NO-OP / CLOSED      DB-8  ✅  NO-OP / CLOSED
> DB-9  ✅  CLOSED              DB-10 ✅  NO-OP / CLOSED
> DB-11 ✅  CLOSED
> DB-12 ✅ **CLOSED**（Supervisor 已正式验收，canonical head `9e374f5`）
> DB-13A ✅ **CLOSED**（已验收）—— canonical SQLite 写入守卫 + 剩余 DAL 清点
> DB-13B ✅ **CLOSED**（已验收）—— COMMUNITY + LEARNING + PUSH + PRAYER 整域
> DB-13C 🔵 **完成待验收** —— realtime 事件日志切到 Postgres + SQLite 写入底线
> ```
>
> ---
>
> ### ⬤ 当前阶段状态（以此为准）
>
> ```
> STAGING DATABASE READY
> DB-3 ~ DB-12  = CLOSED（DB-12 已正式验收）
> DB-13A CANONICAL SQLITE GUARD + REMAINING DAL AUDIT = CLOSED（已验收）
> DB-13B REMAINING APP DAL CUTOVER = CLOSED（已验收）
> DB-13C REALTIME EVENT STORE CUTOVER = 完成，待 Supervisor 验收
> 验收世系      … → 9e374f5 → b7c619a → 156c55a → 1e36ec5 → 099f59b
> ```
>
> ### DB-13C 切换结果（当轮实测）
>
> ```
> ACTIVE SQLITE WRITE TABLES   2 → **1**
> 唯一剩余写表                  users（身份域，属 DB-4 范围，本轮不碰）
> room_realtime_events         运行时读写 = 0（DDL 按 §12 保留，不做 DROP）
> 事件日志                      public.app_room_realtime_events
> eventId                      Postgres GENERATED ALWAYS AS IDENTITY 分配
> createdAt                    Postgres timestamptz ↔ 对外 epoch 毫秒，协议未变
> ```
>
> **多实例口径（精确表达，不夸大）**：
>
> ```
> REALTIME EVENT LOG:            SHARED POSTGRES / CROSS-INSTANCE VISIBLE
> OVERALL BACKEND MULTI-INSTANCE: NOT YET FULLY VERIFIED
>                                 legacy user identity 仍在本地 SQLite
> ```
>
> 旧的「本地文件 SQLite → 服务只能单实例」这句话对**事件日志**已不成立，
> 但对**整个后端**仍然成立 —— 两句必须同时出现，启动日志里也是这么打的。
>
> **而且：事件投递不是无损的。** Postgres 的 IDENTITY 分配顺序 ≠ 提交顺序，
> 拿到较小 id 的事务可能在较大 id 已可见之后才提交。轮询用了 50 个 id 的
> 有界回看窗口缓解，**超出窗口的仍会丢**；`INSERT` 失败的事件更是压根不存在，
> 不可能靠续传补回。真正的兜底是客户端侧的周期性 REST 刷新与重连 full refresh。
> 详见 `docs/operations/DB-13C-REALTIME-CUTOVER-REPORT.md` 的「契约限制」一节。
>
> ### DB-13B 切换结果（当轮实测）
>
> ```
> import db.ts 的运行时消费者   15 → **5**
> 被写入的 SQLite 表           18 → **2**（users · room_realtime_events）
> 已切到 Postgres              COMMUNITY（posts/likes/comments/friends/
>                             recordings/images/announcements）
>                             LEARNING（course_catalog 只读 · course_progress ·
>                             christian_profile · practice_training_state ·
>                             library_books/favorites）
>                             PUSH（push_tokens）
>                             PRAYER 整域（shares/intercessions/reports/topics ·
>                             sessions/items/events · room_reading_state）
> 身份                        全部 Supabase UUID（D-42）
> 刻意保留 SQLite              users · legacy_user_map · refresh_jti ·
>                             room_realtime_events ·
>                             rooms/room_members/room_presence（§12 回滚参考）
> ```
>
> **posts / friends / recordings / images 第一次获得持久化** —— 它们此前存在
> 进程内 `Map`，重启即全丢。回归里有一条专门重启后端再读回来的断言。
>
> **课程目录 admin 写路径已停用**（501 `CATALOG_MUTATION_UNSUPPORTED`），
> 理由与待决产品问题见 **D-43**。目录读取与学习进度正常切换。
>
> 那 15 行按 STAGING-1A11 永久 SKIP 的祷告历史数据**没有被复制**，
> 且切换代码里不存在任何搬运路径。
>
> ### DB-13A 已落地：canonical SQLite 写入守卫
>
> `backend/src/dbPath.ts`（纯函数，与 `startupGuard.ts` 同一套写法）：
>
> ```
> 测试上下文缺 DB_PATH   → 抛错拒绝启动
> canonical 缺省 + 改 schema → 需 AMAS_ALLOW_CANONICAL_SCHEMA_CHANGE=1
> 启动日志               → 总是打印解析出的 DB 路径与来源
> ```
>
> **关键实测**：`tsx --test` 下 `NODE_ENV` 是 undefined，只有
> `NODE_TEST_CONTEXT`。只看 `NODE_ENV==='test'` 的守卫一个测试都拦不到。
> 详见 OPEN_ISSUES #26（P2 RELEASE HARDENING，阻塞 PUBLIC STAGING / PRODUCTION）。
>
> ### 公开 staging 的阻塞项进度
>
> ```
> #22 IPv6 rate-limit 归一化   ✅ CLOSED（2026-09-11）—— 不再阻塞
> #23 rooms-render 间歇红灯    ✅ CLOSED（2026-09-10，commit 099f59b）
> #26 canonical SQLite 写入围堵  🔵 OPEN —— 仍阻塞 PUBLIC STAGING / PRODUCTION
> ```
>
> **注意**：#22 关闭只解除**它自己**那一条闸门。PUBLIC STAGING 仍
> `NOT AUTHORIZED` —— #26 仍在，且真实多用户验收仍缺合法身份。
>
> ### DB-13A 清点结论（当轮实测）
>
> ```
> import db.ts 的运行时消费者   15（11 有写入 / 4 只读）
> 被写入的 SQLite 表           18
> 可直接切（仅需身份适配）      COMMUNITY · LEARNING · PUSH · PRAYER（整域）
> 必须先做 DB-4                users(7) —— **只剩这一张**
> 应暂留 SQLite                room_realtime_events · refresh_jti
>                             rooms/room_members/room_presence（§12 回滚参考）
> ```
>
> `prayer_shares`(12) / `prayer_intercessions`(1) / `room_prayer_topics`(2) 的 15 行
> **不是**在等 DB-4：STAGING-1A11 已按 fixture 溯源永久裁定 SKIP
> （13 行源自 6 个 D-34 装置，2 行是父房间不存在的孤儿）。本地独立核对吻合，
> 且 D-35 的 POTENTIAL_REAL_USER 一行都不占。这三张 Postgres 表是**按裁定为空**，
> 不是尚欠 15 行未迁 —— 切换时「空」就是正确终态。
>
> **posts / friends / recordings / images 根本不在 SQLite —— 它们存在进程内
> `new Map<>()` 里，重启即全丢。** 因此 `db.ts` 里 posts / post_likes /
> post_comments / friend_requests / friendships / image_uploads / recordings
> 七张表是无消费者的死 schema，`refresh_jti`（111 行）也无写入方（#RB-27）。
> 这些域「切到 Postgres」不是数据迁移，而是**第一次获得持久化**。
>
> 完整逐表对照与下一批切换顺序见
> [DB-13A-SQLITE-DAL-INVENTORY.md](../operations/DB-13A-SQLITE-DAL-INVENTORY.md)。
>
> **DB-12 收尾事实**：
>
> ```
> origin/main 已包含      de34fe5 · 88a908b · 本轮 closeout 提交
>                         （fix(db): 旧 SQLite 库升级兼容 —— git log 中紧随 88a908b）
> GitHub CI (88a908b)     SUCCESS
> ROOMS / COURSE FILES / COOPERATION   运行时 = Postgres/Supabase（不是 SQLite）
> SQLite 活跃写入          rooms=0 room_members=0 room_presence=0
>                         course_files=0 cooperation_submissions=0
> 身份口径                 #24 = RESOLVED / D-42
>                         profiles.id = auth.users.id = Supabase UUID
> 真实 staging smoke      10/10 PASS（backend/scripts/db12-staging-smoke.mjs）
>                         以读为主，含**一次受控写入**：只建一行带标记的测试投稿，
>                         验证后只删自己那一行，历史行不动。不是纯只读。
> 旧 SQLite 升级兼容        已修复（见下「旧库升级兼容」）
> ROOM USER WRITE live smoke
>                         EXTERNAL-OWNER BLOCKED —— 目前不存在任何合法 provision
>                         的 staging 学生身份，且**不得**为了让测试通过而造一个。
>                         这条不构成 DB-12 重开。
> 0027                    ABSENT / DO NOT APPLY
> PUBLIC STAGING          NOT AUTHORIZED
> ```
>
> ### 旧库升级兼容（DB-12 closeout）
>
> `CREATE TABLE IF NOT EXISTS` 不会改动已存在的表，所以**升级安装**里
> `prayer_sessions.room_id → rooms(room_id)` 与
> `room_reading_state.room_id → rooms(room_id)` 这两条外键仍在册，
> 而房间已由 Postgres 拥有 —— 实测（`PRAGMA foreign_key_list`）确认
> `backend/data/amas.sqlite` 两条都 PRESENT。
>
> 修复方式：`backend/src/migrations/db12RoomFkCompat.ts` 在启动时按 SQLite 官方
> 12 步流程重建这两张表，**只**去掉指向 `rooms` 的外键。新表 DDL 取自该表自己在
> `sqlite_master` 的真实文本，因此列序 / CHECK / DEFAULT / 其余外键逐字保留。
> 幂等（新库与已升级库均 NO-OP）、事务化、失败即整体回滚。
>
> `room_members.room_id → rooms(room_id)` **刻意不动** —— 该表运行时已无写入，
> 按 DB-12 §12 保留作回滚参考。
>
> **live staging 事实（2026-09-10 只读实测，非引用）**：
>
> ```
> ledger            0001–0026 精确 · 0027 ABSENT
> public tables     54 · RLS 启用 54 · 无 RLS 0 · policies 33 · functions 60
> migration schema  4 张表，anon/authenticated/service_role 的 USAGE 均为 false
> 业务数据           app_rooms 5（全部 host_type=system，无假房主）
>                   app_course_files 68 · app_cooperation_submissions 1
>                   其余 25 张 app_* 表为 0 —— 这是**预期的空状态，不得塞假数据**
> 身份               auth.users 1 · profiles 1 · user_roles 1（applicant）
> 目录               course_catalog 67 · program_catalog 9（开放 bth/gdip/mdiv/dmin）
> row_manifest      107（迁入 74 行 / 跳过 204 行 / 人工复核 0）
> ```
>
> **此前"缺外部凭据、DB-4 暂停、staging 未填充"的记载已全部过期，勿再引用。**
>
> **仍然禁止**：0027 应用到 live（PROPOSED / DO NOT APPLY）· 创建 STG personas ·
> public staging 暴露 · 往空的 app_* 表塞假数据 · 复活 SQLite users/密码哈希 ·
> 把 legacy user id 当作活动身份。
>
> **当前活动任务：DB-13C 已完成，等 Supervisor 验收。** 未开工任何后续阶段
> （STAGING-1B persona 验收 · 0027 · DB-4 · public staging · production）。
>
> 课程目录 admin 写路径维持 501 —— 按裁定是
> `DEFERRED PRODUCT OWNERSHIP DECISION / NON-BLOCKING`，不是 schema 缺陷。
> **本阶段不新增课程管理 UI。** 理由见更正后的 D-43。
>
> **验证环境**：本地 PostgreSQL **17.6**（与 Supabase 目标版本一致）+ 18.6 对照。
> **仍未验证**：真实 Supabase（Auth / PostgREST / RLS 运行时 / SECURITY DEFINER 上下文 /
> 托管扩展 / service_role / storage / realtime）—— 一律标 `ENVIRONMENT-UNVERIFIED`。
>
> **7 个 legacy 账号的处置**（D-34 / D-35）：
> 6 个测试装置 = `TEST FIXTURE / DO NOT MIGRATE TO PRODUCTION`；
> 1 个 `estherzh0528@gmail.com` = `POTENTIAL_REAL_USER / IDENTITY_VERIFICATION_REQUIRED`。
>
> **治理**：D-38 起，同一仓库任一时刻只能有一个 canonical write owner
> （见 `AI_HANDOFF_RULES.md` 顶部的所有权表）。
> `release/post-legacy-gate@e35923b` 状态为 `RELEASE CANDIDATE SUPERSEDED`
> （8/8 能力已在 main），保留为 recovery ref，不删除、不合并。
>
> **D-39**：Docker 不是 staging 前置条件（已实测）。
> **D-40**：staging 与 production 基础设施与数据群体相互隔离。
>
> 详见 `amas-website/docs/operations/` 下的 DB-0 ～ DB-6.1 与 STAGING-0 各报告。

---

## ⚠️ 建立本目录时发现的文档／代码不一致

交接说明称当前阶段为 **P1-1（`5d2df0f`）**，并给出 P1-1 的测试数字。
核对仓库后发现 **代码比该说明更新**：

| | 交接说明 | 仓库真实状态 |
|---|---|---|
| 最新阶段 | P1-1 | **P1-2 已完成** |
| 最新 commit | `5d2df0f` | `ecff6cc` |
| P1-2 状态 | NEXT（未实现） | **DONE**，6 个文件与 `room_reading_state` 表均已存在 |

按 Source of Truth 优先级（代码 > 文档），**本文件以代码为准**。
`5d2df0f` 确实存在且确实是 P1-1，只是它后面还有 4 个提交。

---

## Auth 状态（已在 canonical 主线，不再是并行轨道）

> 本节 2026-09-07 重写。旧版称「Auth 只在 `integration/auth-strategy-b`，main 未受影响」——
> 那在 `78985e5` 合入主线时就已经不成立，属文档失真，现予纠正。

| 项 | 事实 |
|---|---|
| AUTH-M7 运行时身份解析 | ✅ 已在主线（`78985e5`） |
| legacy user authentication | ✅ **已删除**（`d564c4c`），不是"默认关闭" |
| `GET` / `PATCH /api/auth/me` | ✅ 均已接入 `requireAuth` 统一边界 |
| 用户认证唯一来源 | Supabase Auth |
| 授权唯一 Source of Truth | Supabase `user_roles`，按 `principal.authId` 每次现查 |
| 服务认证 | `APP_SECRET` service principal 保留，与 user auth 分离 |
| 验收级别 | **LOCAL VERIFIED**，外部验收全部 `NOT RUN` |

要点：

- 直接 merge `auth/supabase-unification` 会**静默删除** 6 项 Supabase 资产
  （revert `d3e860d` 落在 merge-base 之后）。回归护栏：`auth-adapter-presence.test.ts`。
- Supabase 登录成功 ≠ 拥有 AMAS 身份。`legacy_user_map` 运行时解析，
  解析不出一律 403 `IDENTITY_NOT_PROVISIONED`，**不自动 provision**（fail closed，产品决策）。
- **迁移尚未在任何真实环境执行**：`legacy_user_map` 在本机开发库仍为 0 行。
  真实人口出现前必须先完成 cutover，否则既有用户会被永久锁死（OPEN_ISSUES #17）。
- 详见 [AUTH-P1-GHOST-IDENTITY-FINDING.md](../operations/AUTH-P1-GHOST-IDENTITY-FINDING.md)

**已废弃的分支**（只读历史，不得再合入）：`integration/auth-strategy-b`、
`consolidation/auth-canonical`、`release/auth-final-gate`、
`quarantine/main-parallel-merge-4c139ec`、`recovery/lineage-a-4c139ec`、
`auth/supabase-unification`。

---

## 一句话状态

五个公共语音房间已接上**真实 membership + presence**；读经室已具备**真实共享阅读位置**。
实时语音仍 BLOCKED。下一步是 **P1-3 交通室分享墙**。

---

## 当前阶段

| 项 | 值 |
|---|---|
| **当前 DONE** | RB-01 DB-12 App staging DAL 切换 — `de34fe5` / `88a908b` / 本轮 closeout |
| **当前 NEXT** | 无 —— 等 Supervisor 验收 DB-12 closeout |
| **当前 BLOCKED** | Phase 4B 实时语音（缺真实设备 + LiveKit 凭据） |
| **最近 commit** | 本轮 closeout：`fix(db): 旧 SQLite 库升级兼容 + DB-12 收尾` |
| **分支** | `main`，**已推送，`origin/main` == 本地 HEAD，0 个未推送提交** |

> 产品阶段进度（P1-2 已完成 / P1-3 为 NEXT）见下方「已实现能力」与「当前未实现」，
> 但那两节属**产品功能线**；当前活动的是 RB-01 数据库迁移线，二者不是同一条轨道。

<details><summary>历史提交序列（P1-2 时点，仅供追溯）</summary>

```
03bb842  ux: App 统一中文「信仰成长档案」        ← 当前 HEAD，未推送
ce66cdf  feat(discover): 接收网页快速探索的 5 项初步状态   ← 未推送
2ac94fa  chore: 仓库只保留当前项目本身
ecff6cc  chore: 提供历史瘦身脚本（需人工执行）
2ac94fa  chore: 仓库只保留当前项目本身，旧资料与杂项移出跟踪
d0d6030  P1-2(读经室): 共享阅读位置              ← 当前 DONE
5d2df0f  P1-1(其它房间): 真实 Membership + Presence
9609d22  P0(其它房间): 移除读经室里那整块不可达的旧祷告墙
d8abbd6  P0(其它房间): 拆掉赞美室假播放、举手脚本与四处不兑现的说明文案
```

</details>

---

## 测试基线（2026-09-10 实测 · DB-12 closeout 当轮，非引用）

```
frontend tests                PASS 187  FAIL 0   (21 files)
backend  test:local           PASS 199  FAIL 0   ← 含 DB-12 兼容迁移 18 项
backend  test:external        SKIP（BLOCKED_BY_ENV，缺 AMAS_ENV）

room presence E2E              54/54
room reading position E2E      44/44
rooms render guard             51/51
prayer Phase 5 E2E             24/24
system room moderator E2E      26/26

frontend tsc / backend tsc     clean
build                          PASS
verify:local-release           PASS（聚合门禁 exit 0）

真实 staging smoke             10/10 PASS（含一次受控写入，自行清除）
FAIL 数：0
```

**验收级别：TESTED LOCALLY + 真实 staging smoke（读为主，含一次受控写入）。**
仍**不是** STAGING VERIFIED / PRODUCTION VERIFIED —— 真实写入路径的端到端验收
仍缺一个合法 provision 的 staging 学生身份（EXTERNAL-OWNER BLOCKED）。

<details><summary>历史基线（2026-09-04 / AUTH-M7 时点）</summary>

```
frontend tests                PASS 181  FAIL 0  SKIP 0   (20 files)  ← 2026-09-07 AUTH-M7
backend test:local            PASS 138  FAIL 0  SKIP 0   ← 2026-09-07 AUTH-M7
                              （103->96：删 7 项对已移除端点的测试；+3 项 M7 否定式）
backend test:external         PASS   0  FAIL 0  SKIP 6   ← BLOCKED_BY_ENV（缺 AMAS_ENV）

room presence E2E              54/54
room reading position E2E      44/44
rooms render guard             51/51
prayer Phase 5 E2E             24/24
system room moderator E2E      26/26

frontend tsc                   clean
backend tsc                    clean
build                          PASS

FAIL 数：0
```

> 交接说明给的是 P1-1 时点的数字（无 reading position 44/44、rooms render 为 41/41）。
> 上表是 P1-2 之后的当前值。

**验收级别：TESTED LOCALLY。**（2026-09-07 更正口径）

上述数字全部来自本机进程内测试，**未跨真实 HTTP 边界、未连托管数据库**，
因此**尚未达到 INTEGRATION VERIFIED**，更不是 STAGING / PRODUCTION VERIFIED。

</details>

---

## 已实现能力

### P1-1 真实 Membership + Presence（`5d2df0f`）

```
真实 Membership              真实 Presence
四个公共房间成员在线状态       真实 roster
JWT 身份                     跨房隔离
moderator 权限隔离           后台 presence TTL
真实 leave                   错误隔离
mock transport 回归隔离
```

### P1-2 读经室共享阅读位置（`d0d6030`）

```
房间共同阅读位置存 DB（room_reading_state），非内存
本地阅读位置与房间位置严格分离 —— 普通成员翻章不影响任何人
moderator 显式发布（「带领大家读这里」），滚动不广播
跟随 / 暂停跟随 / 回到房间进度
revision 乐观并发，两个 moderator 并发只有一个成功，另一个 409
经文位置严格校验，复用 public/scripture/cuv.json（66 卷 31,103 节）
只存位置不存正文
非读经房 GET/PUT 均 404
presence 响应不含任何阅读字段
```

---

## Presence 规则（不可破坏）

**Authoritative source**

```
public.app_room_presence             数据表（**Postgres/Supabase**，DB-12 起）
backend/src/staging/roomStore.ts     Postgres 数据层
backend/src/rooms/presence.ts        Presence 唯一业务实现
```

> DB-12 之前这张表在 SQLite（`room_presence`）。那张 SQLite 表的 DDL 按 §12
> 保留作回滚参考，**运行时不再写入**（活跃写入 = 0）。
> 身份列写的是 **Supabase UUID**（D-42），不是 canonical SQLite id。

祷告室与其它四房**共用这一份**，不存在第二套实现。

**生命周期**

```
进房      join → heartbeat → 拉名单
存活      轮询 10s · heartbeat 20s · TTL 45s
后台      停止 heartbeat / polling，让 presence 自然过期
重新可见  立即 heartbeat + reload roster
组件卸载  clearPresence —— 只清在线状态，保留 membership
显式退出  leave —— 解除 membership
```

**Identity**

```
全部来自 JWT。
前端不得发送、后端不得信任：userId · role · name · avatar
```

**在线人数**

```
onlineCount = presence.length
同账号多设备：主键 (room_id, user_id)，只能算一人
```

---

## 共享阅读位置规则（不可破坏）

```
authoritative source   room_reading_state 表
唯一实现               backend/src/routes/roomReading.ts
位置校验               backend/src/rooms/bibleCanon.ts
                       从 public/scripture/cuv.json 派生，不手抄第二份 metadata

canonical 标识          中文书名（"约翰福音"）
                       cuv.json 的键 / BIBLE_STRUCTURE / loadScripture 同一套
                       禁止引入数字 book id（会造出第三套映射）

权限   GET  requireAuth → requireRoomExists → requireRoomMember → requireReadingRoom
       PUT  以上 + requireRoomManager + sessionCommandLimiter
并发   revision + expectedRevision + 条件 UPDATE，changes===0 → 409
```

`following`（跟随与否）是**纯客户端个人状态**，不上报服务器，也不进 presence。

---

## roomId 映射

```
prayer_room · praise_room · bible_reading · preaching_room · fellowship_room
```

前端 `components/CommunityView.tsx` 与后端 `PUBLIC_ROOMS`（`backend/src/db.ts`）
**1:1，无 alias**。前端不维护第二套别名。

五个内置房间 `host_type = 'system'`（`public.app_rooms`），**永远没有真人房主**；
运营权只以 `public.app_room_members.role = 'moderator'` 存在，
由 `backend/scripts/room-moderator.ts` 授予。
详见 [PUBLIC_ROOM_LAUNCH_CHECKLIST.md](../PUBLIC_ROOM_LAUNCH_CHECKLIST.md)。

> DB-12 起房间与成员制在 **Postgres/Supabase**，身份是 Supabase UUID（D-42）。
> 该脚本以 email 为入口，内部经 `legacy_user_map` 换成已 provision 的 UUID；
> 换不出就**拒绝操作**，绝不用 legacy id 代写。

**live staging 当前五个房间均为 0 moderator** —— 机制齐备，但还没给任何人授权。

---

## 当前未实现

```
实时语音 / speaker state / mute / mic / raised hand   ← Phase 4B BLOCKED
P1-3 交通室分享墙                                      ← NEXT
P2  赞美室音频                                         ← 依赖版权授权
共享滚动位置（像素级）/ 多人光标                        ← 需实时通道，见下节
读经室实时推送（现为 3s 轮询）
```

> 原来列在这里的「个人阅读进度持久化」与「按节定位的 UI」两行**已过期**，
> 2026-09-13 本机实现并按下节列出证据；两者都不需要新后端 / 新权限 / 新通道。

### 读经室：已离线实现的两项（2026-09-13）

| 项 | 提交 | 实现落点 | 实测 |
|---|---|---|---|
| 个人阅读进度持久化（OPEN_ISSUES #4，早已 CLOSED） | 见 `ACCEPTANCE_HISTORY` | `services/personalReadingPosition.ts` 按 `身份 + 房间` 分桶；`VoiceRoomOverlay` 进房恢复 | `tests/components/VoiceRoom/personalReadingPosition.test.tsx` |
| 按节定位的 UI（后端早支持 verse） | `a5149e7` → `05e2596` → `72945de` → `d2b78ca` | 点经文行选中并落盘 `{book, chapter, verse}`；主持人可按这一节发布；跟随者高亮并滚到该节；「回到房间进度」带节 | `tests/services/personalReadingVerse.test.ts` + 上表 + `tests/components/VoiceRoom/verseFollowLocate.test.tsx` |

```
一条命令复核        node scripts/verify-verse-locating.mjs   （3 文件 52 项，退出码即结论）
验证条件            本机 happy-dom，网络全部替身（presence / 共同阅读 / 登记 / Gemini 均不出网）
真实多人房间        NOT_RUN —— 没有两个真实账号在同一间房里跑过
真机（Android/iOS）  NOT_RUN —— 本机缺 Android SDK/adb 与 Xcode 签名，见 takeover 状态文件
```

不可破坏的三条仍然成立，且各有断言钉着：
**选个人节不发布** · **跟随不覆盖个人阅读进度** · **晚到的请求不改写屏幕**。

### 共享滚动位置：做到哪一步了（2026-09-13 · `e6f3364`）

原需求把「共享滚动位置」排除在 P1-2 之外（`DEVELOPMENT_ROADMAP.md` P1-2「不做什么」），
契约是**主持人每换一处点一次「带领大家读这里」**。本轮补的是它留下的实际缺口：
主持人一路往下读时，跟随者停在他上次想起来点的那一章。

**已做（有界，无新面）**

```
入口     主持人显式打开的开关「同步我的位置」，默认关
行为     开着：他翻到哪一章 / 选中哪一节，房间位置就跟到哪
         关着：完全是原来的行为（翻页不广播）
通道     PUT /api/rooms/:id/reading-position + 3s 轮询     ← 没有新通道
角色     服务端 requireRoomManager 判定的 canPublish       ← 没有新权限
粒度     书 / 章 / 节（后端本来就校验这三样）              ← 不发滚动像素
节流     最快 3 秒一次且只发最新（后端 sessionCommandLimiter = 30 次/分钟/人）
失败     409 / 429 / 403 一律**停掉自动同步并说明**；
         网络与服务不确定时只说「没能确认这次同步的结果」，不断言服务端没收到
```

实测：`tests/components/VoiceRoom/autoShareReading.test.tsx`（修前 9 红 → 13 绿）、
`tests/services/roomReadingErrorCodes.test.ts`（429 分档）；
一条命令复核 `node scripts/verify-verse-locating.mjs`。
**真实多人房间 / 真机 NOT_RUN。**

**仍未做：像素级共享滚动 · 多人光标**

它们不是「再写点前端」就能有的，卡点是真实的：

```
方案 A  继续用现有 PUT 发更细的位置
        ✗ 每次滚动都写一次会撞上 30 次/分钟/人的命令限流；
          要做就得调限流器 → 属于部署与安全配置决定，本会话不碰
方案 B  实时通道（Supabase Realtime / WebSocket）
        需要先定：谁能广播、谁能订阅（现有 room_members / moderator 角色
        到频道策略的映射）、广播频率上限、断线回退到轮询的语义，
        以及一份可用的凭据 —— 凭据与策略都属于真实配置，未授权不动
方案 C  只把轮询调快
        ✗ 治标；且 3s 已经是当初权衡过的值，改它要有真实流量依据
```

结论：**BLOCKED_ON_DECISION + BLOCKED_EXTERNAL**。
需要的是一句产品决定（共享的是「滚动位置」还是「当前节」）加一套频道策略与凭据，
不是更多前端代码。在那之前，「同步我的位置」已经覆盖了绝大多数带读场景。

---

## 验证脚本（改动后必跑）

```bash
npm run verify:local-release          # ← 一条命令跑完下面全部（&& 串联，任一红即停）
```

它等价于：

```bash
npm test                              # 前端：140 文件 / 1524 用例（2026-09-16 实测）
cd backend && npm run test:local      # 后端：340 用例（2026-09-16 实测）—— 先见下方「better-sqlite3 原生模块」
node scripts/verify-room-presence.mjs           # 54/54
node scripts/verify-room-reading-position.mjs   # 44/44
node scripts/verify-rooms-render.mjs            # 51/51（真浏览器）
node scripts/verify-phase5.mjs                  # 24/24（真浏览器）
node scripts/verify-system-room-moderator.mjs   # 26/26
```

> 「前端 187」「122 / 1360」都是旧数字。上面那行是 2026-09-16 在这台机器上实测的，
> 复现命令就是 `npm test` 自己 —— 它最后一行会打印 `Test Files` / `Tests` 两个计数；
> 后端那行看 `npm run test:local` 末尾的 `ℹ tests` 计数。数字会随新增测试增长，
> 对不上时先重跑再改文档，别反过来。

另外两条门槛（都不在 `verify:local-release` 里，但改动后值得各跑一次）：

```bash
./scripts/verify.sh                   # CSC 门槛：前后端 tsc + 后端失败路径 + npm test
npm run verify:ui-flows               # 13 个真浏览器流程脚本（并发 3，2026-09-16 实测 539s，13/13）
                                      # 串行时代是 1544s 且任一红就截断；排障可用 UI_FLOWS_CONCURRENCY=1
                                      # 只跑其中几条：node scripts/run-ui-flows.mjs touch modal
```

五个回归脚本都跑在**假 Supabase**上（`scripts/helpers/regression-auth.mjs`），
启动后会 `seedSystemRooms()` 把 5 个内置房间播种到 `app_rooms` —— DB-12 之后
房间不在 SQLite，不播种这些脚本会全部 404。

`verify-rooms-render.mjs` 与 `verify-phase5.mjs` 需要 Chrome。Chrome 路径由
`scripts/helpers/chrome.mjs` 按平台探测（Windows / macOS / Linux），也可以用
`CHROME_PATH` 指定；在这之前这些脚本只认 Windows 路径，在装着 Chrome 的 Mac 上
照样会退出 1 并打印「找不到 Chrome」。

### better-sqlite3 原生模块（后端测试与回归脚本的前提）

`better-sqlite3` 是按 Node ABI 编译的原生模块。换了 Node 大版本而没重编，
`cd backend && npm run test:local` 与 `npm run test:regression` 会整片起不来：

```
NODE_MODULE_VERSION 127 ... requires NODE_MODULE_VERSION 137  (ERR_DLOPEN_FAILED)
```

2026-09-14 上午就是这样（模块按 Node 22 编，机器上是 Node 24），经 Enos 批准
`npm rebuild better-sqlite3` 后恢复加载。2026-09-16 实测：`test:local` 340/340；
`npm run test:regression` **整链退出 0**（54/44/51/24/26）—— 此前 `verify-rooms-render.mjs`
一直 50/51（讲道室「讲章」，抽组件时标题被改掉），`&&` 串联因此停在第三步、后两个脚本从未跑到。
跑后端之前先用一条命令确认模块可用：

```bash
node scripts/check-sqlite-native.mjs   # 只开 :memory:；OK 退出 0，ABI 不匹配时退出 1 并给出修法
```

它不通过时后端两条就是 NOT_RUN，**不要把它当成「已跑绿」写进验收**。
