# 《AMAS 课程总表 V1.0》同步方案（2026-09-23）

本文件是**断点续传用的施工图**。Enos 的决定已逐条记在这里，下次开工直接照做，不用重新问。
截至写下本文件：**尚未改动任何代码**（`services/catalog.ts` 已还原到 HEAD，无半成品）。

## 一、Enos 已确认的决定（2026-09-23）

| # | 问题 | 决定 |
|---|---|---|
| 1 | 同步到哪个仓库 | **AMAS Web**（`amas-web/worktrees/website-cachebust-coverage`，分支 `csc/2026-09-14`）；但权威源在 App 仓库，两边都要改 |
| 2 | 改到什么程度 | 数据 + 页面 + 学士学位要求 |
| 3 | 32 项与现有 67 门目录的关系 | **只换掉学士部分**；硕士、博士条目不动 |
| 4 | 改名 / 合并对照表 | **按下面第二节的对照表执行**（改名沿用原课程，讲义不丢） |
| 5 | Supabase 迁移 | **只写迁移文件，不应用**；由 Enos 亲自跑到生产 |
| 6 | V1.0 是不是手册等的「正式学分表批准」 | **是，按正式批准处理** —— 放开 credits 闸门，页面开始显示学分 |
| 7 | B.Th 毕业总学分 90 还是 77 | **改成 77，全站跟着改** |
| 8 | 实践训练 | **从「11 项、不计学分」换成「5 项、7 学分」**，手册四语言承诺段一并改 |

### 一条未确认、需要开工前确认的小事
现有目录里 `c_lay_systematic`（平信徒系统神学）、`c_smallgroup`（小组运营）、`c_warfare`（属灵争战）
现在挂 `level: BTH`，但不在 V1.0 的 27 门里。按「学士 = 这 27 门」的口径它们要**退出学士方案**。
计划做法：去掉这三条的 `level`（回到无层级 = 证书层），不删课、不动讲义。若 Enos 另有安排，只改这一处。

## 二、对照表（27 门课程，70 学分）

`动作` 列：改名 = 沿用原 id 只改 title；合并 = 两门并一门，保留被引用的那个 id；新增 = 全新 id。

| # | V1.0 科目 | 学分 | V1.0 种类 | 原目录 | 动作 | 结果 id | 7 大类归属 |
|---:|---|---:|---|---|---|---|---|
| 1 | 圣经综合概观 | 3 | 圣经与书卷 | 认识圣经（圣经综合概观） | 改名 | `c_bible_intro` | BB |
| 2 | 创世记 | 3 | 圣经与书卷 | 创世记 | level DMIN→BTH | `c_dr_genesis` | OT |
| 3 | 旧约救赎预表神学 | 3 | 圣经与书卷 | — | 新增 | `c_ot_typology` | TH |
| 4 | 四福音概论 | 4 | 圣经与书卷 | — | 新增 | `c_gospels_intro` | NT |
| 5 | 马太福音 | 3 | 圣经与书卷 | 马太福音 | MDIV→BTH | `c_matthew` | NT |
| 6 | 使徒行传 | 3 | 圣经与书卷 | 使徒行传 | 已是 BTH | `c_acts` | NT |
| 7 | 罗马书 | 3 | 圣经与书卷 | 罗马书 | MDIV→BTH | `c_romans` | NT |
| 8 | 哥林多前书 | 3 | 圣经与书卷 | 哥林多前书 | 已是 BTH | `c_1cor` | NT |
| 9 | 以弗所书 | 2 | 圣经与书卷 | 以弗所书 | MDIV→BTH | `c_ephesians` | NT |
| 10 | 希伯来书 | 3 | 圣经与书卷 | 希伯来书 | DMIN→BTH | `c_hebrews` | NT |
| 11 | 雅各书 | 2 | 圣经与书卷 | 雅各书 | DMIN→BTH | `c_dr_james` | NT |
| 12 | 帖撒罗尼迦前后书 | 2 | 圣经与书卷 | 帖前 + 帖后 | **合并** | `c_thess`（新 id，两个旧 id 退役） | NT |
| 13 | 新信徒教材 | 2 | 信仰基础与生命 | 新信徒教材 | →BTH | `c_newbeliever_material` | PR |
| 14 | 新信徒事工 | 2 | 信仰基础与生命 | 新信徒事工 | →BTH | `c_newbeliever` | PR |
| 15 | 确信生活 | 2 | 信仰基础与生命 | 确信生活 | →BTH | `c_assurance` | PR |
| 16 | 门徒生活 | 2 | 信仰基础与生命 | 门徒训练 | 改名 | `c_disciple` | PR |
| 17 | 祷告与灵修生活 | 3 | 信仰基础与生命 | 祷告与灵修生活 | →BTH | `c_prayer` | PR |
| 18 | 神话语的内在医治 | 3 | 信仰基础与生命 | 神的话语医治 + 内在医治 | **合并** | `c_healing_inner`（保留，因被推荐系统引用；`c_healing_word` 退役） | PR |
| 19 | 礼拜学 | 2 | 信仰基础与生命 | 礼拜学（礼拜顺序） | 改名 | `c_worship_order` | PR |
| 20 | 传道法 | 3 | 事奉与使命 | 传道法 | 已是 BTH | `c_evangelism` | PR |
| 21 | 讲道学 | 3 | 事奉与使命 | 讲道学 | →BTH | `c_homiletics` | PR |
| 22 | 异象与使命 | 2 | 事奉与使命 | — | 新增 | `c_vision_mission` | PR |
| 23 | 人工智能与教牧实践 | 2 | 事奉与使命 | 人工智能与教牧实践 | →BTH | `c_ai_ministry` | LA |
| 24 | 世界教会史 | 3 | 历史、文化与传统 | 世界教会史 | →BTH | `c_world_church_history` | HI |
| 25 | 中国教会史与信仰根基 | 3 | 历史、文化与传统 | 中国教会史 + 中国教会的神学根基 | **合并** | `c_china_church_history`（保留；`c_china_theology` 退役） | HI |
| 26 | 以色列文化 | 2 | 历史、文化与传统 | 以色列文化 | →BTH | `c_israel_culture` | HI |
| 27 | 基督教宗派与神学思想 | 2 | 历史、文化与传统 | — | 新增 | `c_denominations` | TH |

学分校验：圣经与书卷 12 门 34 + 信仰基础与生命 7 门 16 + 事奉与使命 4 门 10 + 历史文化与传统 4 门 10 = **70 ✓**

### 实践训练（5 项，7 学分）
`读经训练 1` / `灵修训练 1` / `祷告训练 2` / `传道训练 2` / `奉献训练 1` = **7 ✓**
不进 `OFFICIAL_CATALOG`（那是课程目录），单独作为培养方案里的训练项。

**合计 70 + 7 = 77 学分，32 项。**

## 三、目录总数与分类计数的变化

67 − 2（帖前帖后）+ 1（`c_thess`）− 1（`c_healing_word`）− 1（`c_china_theology`）+ 4（新增）= **68 门**

| 类别 | 原 | 新 | 变化原因 |
|---|---:|---:|---|
| 新约书卷 NT | 27 | 27 | −2 帖前后 +1 合并 +1 四福音概论 |
| 旧约书卷 OT | 2 | 2 | — |
| 圣经基础与研经 BB | 3 | 3 | — |
| 神学与思想 TH | 11 | **12** | −1 中国教会的神学根基 +1 旧约救赎预表神学 +1 基督教宗派与神学思想 |
| 实践神学与牧养 PR | 18 | 18 | −1 神的话语医治（合并）+1 异象与使命 |
| 历史与文化 HI | 3 | 3 | — |
| 语言与工具 LA | 3 | 3 | — |

`RETIRED_COURSE_IDS` 从 4 个变 8 个：原 4 个 + `c_1thess` `c_2thess` `c_healing_word` `c_china_theology`
（这四个在 App 代码里零引用，已确认，退役不会打破引用完整性测试。）

## 四、施工顺序与命中的文件

### 第 1 步 · App 仓库（权威源）
- `services/catalog.ts` —— 合并/改名/新增/level/`credits?: number` 字段；`CATALOG_TOTAL` 注释 67→68；`RETIRED_COURSE_IDS` 扩到 8
- `services/bthProgram.ts`（新建）—— 学士培养方案 V1.0：5 个方案内分类、27 门课 + 5 项训练、核心点、77 学分合计
- `components/College/programData.ts` —— B.Th 的 `badges` 与 `credits` 分项：120 学分 → 77（分项要按新 5 分类重算）
- `components/College/AdmissionsSection.tsx:269-276` —— `gradRequirements` 里 B.Th 的 120 改 77
- 测试跟着改：`tests/services/courseReferenceIntegrity.test.ts`（`toBe(67)`→68）、`tests/services/programData.test.ts`
- `components/Dashboard.tsx:183` 首页「67 课程」由 `CATALOG_TOTAL` 推导，自动变 68

### 第 2 步 · AMAS Web 仓库（镜像 + 页面）
- `supabase/migrations/00xx_bth_curriculum_v1.sql`（新建，**只写不跑**）——
  放开 `course_catalog_guard()` 的 credits 禁写（0016:141-142）与 `n > 67` 上限；补 credits 列值；
  合并/改名/新增课程；`program_catalog` 的 bth 行 90 学分 → 77
- `scripts/gen-course-catalog.mjs:44-47` —— `rows.length !== 67` 改 68，输出加 credits 列
- `index.html` —— 67 张课程卡 → 68（含改名与合并）；L656-674 实践训练面板 11 项 → 5 项并去掉「不计入毕业学分」；L708 B.Th 90 学分 → 77
- `assets/js/main.js` —— 四语言 `courseCards.0..66` → `0..67`；`chat.kb.courses` / `chat.kb.programs` 的 67/90/11 项数字；`programs.items.bth.desc`
- `portal/student/courses/index.html:82-85` —— 「本页不显示任何课程的学分数值」这段声明要改写（现在有正式学分表了）
- `docs/handbook/handbook-{zh,en,ko,th}.html` —— 第五节学分边界 callout、第六节 11 项实践训练承诺段、L362 待确认清单第一条

### 第 3 步 · 被钉住的测试（改数字前必然全红，属预期）
- `supabase/tests/portal2b_catalog_consistency.mjs` —— C02/C06/C07/C09（67 门、credits 全 null、课程卡 67 张、七大类计数）
- `supabase/tests/portal2b_acceptance.sql` —— B01 67 门、写 credits 必须失败、第 68 门插入必须失败、`my_learning` 返回 67 行
- `supabase/tests/db6_course_contract.sql:189/198/202` —— credits 非 null = 0、distinct category = 7
- `scripts/test-portal-pages.mjs:522` —— 「页面不出现任何学分数值」`!/\d+\s*学分/`
- `scripts/test-course-cta.mjs:144` —— 卡片数 === 67
- `supabase/tests/db6_rollback.sql:20-22` / `db3_schema_contract.sql:475-487`

## 五、开工前要知道的三件事

1. **credits 在 Web 仓库是制度性禁写的**：数据库 trigger 明写「credits 未经正式学分表批准不得填写」。
   本次放开的依据就是 V1.0 这张表 —— 迁移文件里要把这句依据写进注释，别让后人以为是绕过闸门。
2. **改完 App 不改 Web，一致性守卫会红**：`portal2b_catalog_consistency.mjs` 拿 App 的 `OFFICIAL_CATALOG`
   跟 Web 的三份镜像对账。两个仓库必须同一轮改完。
3. **手册那段承诺是对学生的**：「实践训练不作为延迟毕业、拒绝毕业或拒绝授位的理由」。
   改成计学分等于改制度，四语言版本要一起改，别只改中文版。

## 六、原始来源
Enos 于 2026-09-23 提供的 `AMAS_课程总表_V1.0_2026-09-23.md` / `.pdf`（逐项口头确认）。
PDF 版比 md 版多一列「课件状态」（已有可审 / 有素材需编辑 / 确定重做 / 需新撰写 / 需训练手册），
本轮没同步这一列 —— Enos 选的范围是「数据 + 页面 + 学士学位要求」，课件状态另议。
