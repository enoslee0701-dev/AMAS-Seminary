# AMAS 语音房 2.0 · 完整开发文档

> 版本 v1 · 2026-12-09 · 作者 Claude（执行者）· 待 Enos 审阅
> 状态：**设计定稿前的完整草案**。第 1 期（不改数据库、不部署）按本文直接开发；
> 第 2、3 期里标「需 Enos 决定」的部分，批准后再做。
>
> 读法：只想知道「做成什么样」→ 看 §1、§4、§5；开发 → 看 §7–§10；要拍板 → 看 §12。

---

## 0. 一句话

**语音房不是「五种颜色的聊天室」，而是「把教会里真实发生的聚会搬到线上」。**
每一间房都是一种聚会：祷告会、敬拜、读经、查经、讲道、团契、灵修、课堂答疑、宣教分享。
玩法借鉴主流语音房成熟的「麦位制」（主持位 + 发言麦位 + 台下听众、举手上麦、排麦、计时），
但去掉打赏、礼物、等级、PK、抽奖这些把聚会变成消费的东西。

---

## 1. 定位与原则

### 1.1 定位
AMAS App 的特色入口：「随时有人一起祷告、一起读经、一起敬拜」。
目标用户：学院师生、校友、合作教会的弟兄姊妹；大多数房间 3–30 人，讲道/讲座类最多约 500 人在听。

### 1.2 七条设计原则（后面每个功能都要过这七条）

| # | 原则 | 落到产品上 |
|---|---|---|
| P1 | **聚会为本** | 房间按「聚会形式」设计流程（议程、轮流、计时、安静），不是按「热闹」设计 |
| P2 | **有序** | 默认「举手 → 主持同意 → 上麦」；主持可闭麦、请下麦、锁麦位。**主持不能替别人开麦** |
| P3 | **安静与安全** | 进房默认只听不说；不申请麦克风权限，直到你点「上麦」 |
| P4 | **代祷保密** | 代祷内容只在房内可见、可匿名；不录音、不转写，除非全体台上人同意（第 3 期，需 Enos 决定） |
| P5 | **不商业化** | 不做礼物、打赏、贡献榜、等级、PK、抽奖、付费房 |
| P6 | **诚实** | 没接通的功能不显示、不承诺（延续现有「房间说明只写已接通的」规矩） |
| P7 | **复用** | 成员制、在线状态、实时事件、祷告会议程、共读位置、分享墙、LiveKit 令牌——已有的全部复用，不另起炉灶 |

### 1.3 推翻什么、保留什么

| 推翻 | 原因 |
|---|---|
| 「房间 = 一种主题皮肤」：五间房各写各的界面与状态 | 每加一种房就要复制一遍；赞美室、讲道室、交通室长期只有空壳 |
| 语音只有「加入语音 / 开关麦」两个按钮，任何成员都能开麦 | 多人房间没有秩序；讲道时谁都能插话 |
| 没有「台上 / 台下」之分 | 无法支撑讲道、讲座、见证会这类一人讲多人听的聚会 |
| 大厅只有 5 个固定房间 + 本机记住的自建房 | 别人建的房看不到，房间里有没有人也看不到 |

| 保留并复用 | 位置 |
|---|---|
| 成员制（谁能进）/ 在线状态（谁在）/ 语音连接（谁连着音频）三者分离 | `backend/src/middleware/roomAuth.ts`、`useRoomPresence.ts`、`useRoomVoice.ts` |
| 祷告会议程（有序事项 + 当前项 + 带领人 + 乐观并发） | `backend/src/routes/prayerSession.ts` |
| 共读位置同步（主持带读、成员跟随） | `backend/src/routes/roomReading.ts`、`useSharedReading.ts` |
| 代祷/分享墙（匿名、代祷登记、隐藏、举报） | `backend/src/routes/prayer.ts`、`FellowshipShareWall.tsx` |
| 实时失效通知（SSE，断线续传） | `backend/src/routes/roomStream.ts`、`realtime/roomEvents.ts` |
| LiveKit 令牌（服务器派生身份、最小权限、15 分钟有效） | `backend/src/routes/voice.ts`、`services/voiceTransport/LiveKitTransport.ts` |
| 全本和合本离线经文 | `public/scripture/cuv.json` |

---

## 2. 现状（2026-12-09 实测）

| 能力 | 祷告室 | 读经室 | 讲道室 | 赞美室 | 交通室 |
|---|---|---|---|---|---|
| 成员 / 在线（服务器） | ✅ | ✅ | ✅ | ✅ | ✅ |
| 实时语音 | 有入口，**未部署 LiveKit** | 同左 | 同左 | 同左 | 同左 |
| 台上台下 / 麦位 / 举手 | ✗ | ✗ | ✗ | ✗ | ✗ |
| 专属聚会功能 | 议程、代祷墙、主题 | 共读带读 | 讲章笔记（本机） | 歌词（本机） | 分享墙 |
| 公屏文字 / 回应 | ✗ | ✗ | ✗ | ✗ | ✗ |
| 大厅可见别人建的房 | ✗ | | | | |

另外实测发现两处会让真机语音直接失败的问题（第 1 期修）：

1. **安卓清单没有麦克风权限**：`android/app/src/main/AndroidManifest.xml` 只声明了 `INTERNET`，
   WebView 里 `getUserMedia` 拿不到麦克风（需要 `RECORD_AUDIO` 与 `MODIFY_AUDIO_SETTINGS`）。
2. **语音令牌给所有成员发布权限**：`voice.ts` 对每个成员都下发 `canPublish: true`，
   「谁能说话」完全由客户端自觉，讲道类房间无法保证秩序。

---

## 3. 参考：主流语音房与基督徒音频产品

> 本节由调研整理，链接见附录 E。结论先行：

**直接借鉴**：麦位制（主持位 + N 个发言位）、举手 / 邀请上麦、排麦（轮流）、锁麦位、主持闭麦、全员闭麦、
公屏文字、轻量表情回应、房间公告、发言计时、大厅分类 + 「正在进行」、分享房间卡片、预约开播提醒、
台上台下两层（Clubhouse / Discord Stage / X Spaces 都是这一结构）。

**改造后借鉴**：
- 「点歌」→ **点诗分享**：点一首诗歌，并说说它为什么对你重要（不是播放比赛）。
- 「PK / 连麦」→ **见证接力**：每人限时分享，主持依次请上麦。
- 「背景音乐」→ **敬拜领唱的音乐模式**：只给领唱者关闭降噪 / 回声消除，提高音质。
- 「房间小游戏」→ **破冰话题卡、背经接龙**。

**不做**：礼物与打赏、贡献榜、财富 / 魅力等级、付费上麦、PK 输赢、抽奖、美颜变声、陌生人随机匹配。

**基督徒产品的共同做法**（Hallow、YouVersion、Pray.com、24-7 Prayer 等）：
引导式祷告 / 默想（分段 + 安静计时）、读经计划与共读、代祷请求列表（可标「已蒙应允」）、
24 小时守望的「整点认领」节奏、讲道笔记、对代祷内容的保密约定。

### 3A. 对照表（2026-12-09 调研；† = 官方页无法直接抓取，取自搜索摘录；来源编号见附录 E）

**主流语音房**

| 产品 | 台上台下 / 麦位 | 管控 | 值得学的 |
|---|---|---|---|
| Clubhouse [1][2][3] | 主持 / 讲者 / 听众；举手由主持批准或主持邀请；主持可关闭举手 | 静音讲者、移下台 | 公开 / 关注者 / 邀请制三种房；30 秒片段与回放（可关） |
| X Spaces† [5] | 主持 1 + 联合主持 ≤2 + 发言 ≤11；听众「Request」申请 | 移出、静音、举报、屏蔽（全站生效）；主持离开由联合主持接管 | 提前 14 天预约；默认字幕；预设表情 |
| Discord Stage† [7] | 观众默认静音，举手由主持批准；主持可移回观众席 | Stage 只在社区服务器开放 | 大规模单向分享 |
| Telegram [11][12][13] | 群里常驻语音，被静音的听众可举手 | 录音时全员看到红点；「发言者链接」「听众链接」分开 | 预约 + 倒计时，到点由管理员手动开始 |
| 国内语音房（腾讯 TRTC 文档为业界参考）[15][16] | 申请上麦；邀请上麦（**需对方接受**）；踢下麦；闭麦（远端能关不能开）；锁麦；移麦；自由麦 / 申请麦两种模式 | YY 麦序 + 场控 [17] | 麦位网格本身就是用户熟悉的界面 |
| 娱乐类（TT、Soul、鱼耳、hello、Yalla 等）[18]–[26] | 多麦位、团战、点唱、海龟汤、卧底等游戏 | — | 话题派对、点唱 → 我们改成点诗分享；**礼物 / 付费锁房不做** |

**基督徒产品**

| 产品 | 有无实时语音房 | 值得学的 |
|---|---|---|
| Hallow [27][28][29] | 无（有小组消息） | 代祷意向 240 字、私密 / 指定小组可见；「某某和另外 20 人为你祷告」聚合通知；代祷运动 |
| YouVersion [30][31][32] | 无 | 祷告列表可私密或分享给好友；一起「庆祝已蒙应允」 |
| Pray.com [33][34] | 无 | 代祷墙可匿名；教会群组 |
| Lectio 365（24-7 Prayer）[35] | 录播 | 早 P.R.A.Y. / 午主祷文 / 晚省察 的一日节律 |
| Church Online Platform [37][38] | 直播 + 聊天 | 观众点「Request Prayer」与同工一对一实时代祷；「Prayer Moment」 |
| FaithTime、Prayer Rooms 等 [39][41] | FaithTime 有语音空间（主打「不必发言」） | 私密房管理员审批；角色分牧者 / 协调人 / 成员 / 访客；「已祷告」标记 |
| 24-7 Prayer 祷告室 [43][44] | — | **按 1 小时认领时段**，一周日历，多人可同签，显示是否接近排满 |
| 线上接力祷告（Exeter 教区）[46] | Zoom | 每人认领 1 小时，上一棒欢迎并移交主持 |
| Lectio Divina 小组 [47][48][49] | — | 同一段经文读三遍，每遍后安静 4–10 分钟；第一轮只说一个词；4–8 人为宜 |
| 华人线上读经 / 守望 [53][55] | 微信 / Zoom | 带领者 + 助手；每日 5–10 章；守望按凌晨 / 上午 / 下午 / 晚上认领 |

调研里**没有找到**把「歌词同步」「讲道提纲」与语音房联在一起的现成产品——这正是 AMAS 可以做出特色的地方。

**开源参考**（只借思路；无许可证的不拷代码）

| 仓库 | 许可 | 借什么 |
|---|---|---|
| livekit-examples/livestream [89] | 无 LICENSE | 「举手 + 被邀请」两个都满足才给 canPublish；raise_hand / invite_to_stage / remove_from_stage 三个接口 |
| benawad/dogehouse [90][91] | MIT | 房间权限字段（isSpeaker / isMod / askedToSpeak）；屏蔽分「本房 / 全站」两层 |
| jech/galene [93] | MIT | 主持能远程静音、不能远程开麦（与本文规则 3 一致）；录音开关 |
| jam-systems/jam [92] | AGPL | 邀请上台、表情动画（AGPL，只看不拷） |

---

## 4. 房间体系

### 4.1 五个概念

```
房间 Room ── 有一个「主题 Theme」（祷告 / 敬拜 / 读经 …），决定配色、图标、房内专属工具
   │
   ├─ 聚会形式 Format ── 同一主题下的不同开法（祷告室：同心祷告会 / 接力祷告 / 安静祷告）
   │                     决定：麦位数、上麦方式、默认计时、流程步骤
   │
   ├─ 台上 Stage ── 主持位 + N 个发言麦位；只有台上的人能开麦
   ├─ 台下 Audience ── 其余在线成员，只听；可以举手、发文字、点回应
   └─ 一场聚会 Session ── 有开始和结束；议程 / 计时 / 轮流顺序都挂在这里
```

### 4.2 角色

| 角色 | 谁 | 能做什么 |
|---|---|---|
| **房主** host | 自建房的创建者；内置公共房间**没有房主**（`host_type='system'`） | 全部主持操作；改房间设置 |
| **同工** moderator | 服务器上授予的本房 moderator（现有 CLI，**不自动指派**） | 全部主持操作；不能改房间设置 |
| **发言者** speaker | 当前坐在麦位上的人 | 开 / 关自己的麦；下麦 |
| **听众** listener | 在线但不在麦位上的成员 | 听；举手；公屏文字；回应 |

「主持」= 房主或同工（代码里叫 manager，沿用 `requireRoomManager`）。
**不新增角色、不新增权限来源**——同工仍只能由服务器 CLI 授予（权限变更是 RED，不在本期）。

### 4.3 上麦方式（每个房间同一时刻只用一种，主持可切换）

| 方式 | 规则 | 适合 |
|---|---|---|
| **自由麦** free | 空麦位谁都可以直接坐上去 | 小团契、熟人祷告会 |
| **申请麦** request | 听众举手 → 主持同意 → 上麦；主持也可直接邀请 | 默认；讲道问答、大房间 |
| **排麦** queue | 举手即排队；主持点「下一位」或计时到了自动轮到下一位 | 接力祷告、轮流读经、见证会 |
| **仅邀请** invite | 不能举手，只有主持邀请 | 正式讲道、需要安静的环节 |

### 4.4 麦位布局

| 布局 | 主持位 | 发言位 | 用于 |
|---|---|---|---|
| 讲台 podium | 1 | 4 | 讲道、讲座、课堂、宣教分享 |
| 圆桌 circle | 1 | 8 | 团契、查经、同心祷告 |
| 小组 small | 1 | 4 | 灵修、关怀、小组祷告 |
| 敬拜 worship | 1（领唱） | 4（伴唱 / 读经） | 敬拜 |

主持位只能由主持坐；主持不在台上时，主持位空着，台上其他人照常发言。

### 4.5 九种主题房（总表）

| 主题 | 代码 | 状态 | 聚会形式（Format） | 默认布局 / 上麦 |
|---|---|---|---|---|
| 祷告室 | `prayer` | 已有，升级 | 同心祷告会 · 接力祷告 · 安静祷告 · 守望祷告（3 期） | 圆桌 / 申请 · 排麦 |
| 敬拜室 | `praise` | 已有，重做 | 诗歌敬拜 · 点诗分享 | 敬拜 / 仅邀请 · 排麦 |
| 读经室 | `bible` | 已有，升级 | 共读 · 轮流读经 · 背经接龙 | 圆桌 / 自由 · 排麦 |
| 查经室 | `study` | **新** | 归纳查经（观察 → 解释 → 应用） | 圆桌 / 申请 |
| 讲道室 | `preaching` | 已有，重做 | 讲道 · 专题讲座 · 见证会 | 讲台 / 仅邀请 · 排麦 |
| 团契室 | `fellowship` | 已有，升级 | 圆桌交通 · 破冰话题 · 感恩分享 | 圆桌 / 自由 |
| 灵修室 | `devotion` | **新** | 晨更 · 默想读经（Lectio Divina）· 省察祷告 | 小组 / 仅邀请 |
| 课堂答疑 | `classroom` | **新** | 答疑时间 · 读书会 | 讲台 / 申请 |
| 宣教分享 | `mission` | **新** | 禾场分享 · 宣教代祷 | 讲台 / 仅邀请 |
| 关怀室 | `care` | **3 期，需 Enos 决定** | 一对一 / 小组关怀 | 小组 / 仅邀请 |

> 「关怀室」涉及一对一私密通话与未成年人保护，必须先定政策（§12 决定 4），本期不做。

---

## 5. 各主题房详细设计

每间房都写同样七项：场景 · 角色与麦位 · 流程 · 功能（P0 本期必做 / P1 本期尽量 / P2 以后）· 主持工具 · 安全要点 · 验收。

### 5.1 祷告室 `prayer`

**场景**：周间祷告会、小组同心祷告、为某件事接力祷告、深夜有人想找人一起祷告。

**聚会形式**

| 形式 | 流程 | 上麦 |
|---|---|---|
| 同心祷告会 | 开场诗篇 → 按议程逐项（已有 prayer_sessions）→ 每项请 1–3 人上麦祷告 → 主持结束祷告 → 生成纪要 | 申请麦 |
| 接力祷告 | 主持设每人时长（默认 3 分钟）→ 大家举手排队 → 轮到谁谁上麦 → 计时到提示「请做结束祷告」，30 秒后自动请下一位 | 排麦 |
| 安静祷告 | 不开麦；全房一个共同计时（如 10 分钟），代祷墙列出事项，大家各自默祷；结束时一起说「阿们」回应 | 无（台上只有主持） |
| 守望祷告（3 期） | 24 小时分成 48 个半点时段，成员认领；到点推送提醒；房间常开 | — |

**功能**
- P0：麦位 + 举手 / 排麦；接力计时；议程当前项显示在台上上方；代祷墙沿用；回应「🙏 我在代祷」「阿们」。
- P1：代祷事项三种状态「代祷中 / 已蒙应允 / 已归档」，蒙应允时为它祷告过的人收到「一起感恩」提醒（参照 YouVersion、Hallow；需加字段 → 第 2 期）；祷告会结束纪要里列出「本场为哪些事项祷告了」（已有纪要能力）。
- P2：守望时段认领与提醒：按整点认领（参照 24-7 Prayer），一周日历，多人可同签，显示哪些时段还空着；上一棒结束时把主持交给下一棒。

**主持工具**：开始 / 结束祷告会、切议程项、请某人祷告（邀请上麦）、接力顺序调整、全员闭麦。

**安全要点**：代祷内容可能涉及第三方隐私（病情、家事）——房内可见、可匿名、可隐藏、可举报（已有）；**不录音**。

**验收**：3 人在同一房间：A 主持开始接力祷告，B、C 举手排队；B 上麦计时，到时自动换 C；B 下麦后无法再开麦。

### 5.2 敬拜室 `praise`

**场景**：线上诗歌敬拜、聚会前的预备敬拜、诗歌分享会。

| 形式 | 流程 | 上麦 |
|---|---|---|
| 诗歌敬拜 | 领唱者坐主持位（或被邀请到 1 号麦）→ 开「音乐模式」→ 选歌单里的诗歌 → **歌词按段同步**到所有人屏幕 → 两首之间可读一段经文 | 仅邀请 |
| 点诗分享 | 成员排麦，上麦后说出一首诗歌和它对自己的意义，可以清唱一段；全房看同一份歌词 | 排麦 |

**功能**
- P0：歌词同步（主持翻到哪一段，大家看到哪一段；歌词由房主输入或从本场歌单选）；音乐模式（领唱关闭回声消除 / 降噪 / 自动增益，提高码率）；麦位；回应「哈利路亚」「阿们」。
- P1：本场歌单（主持建立，排序，当前首）。
- P2：内置公版圣诗歌词库（**版权需 Enos 确认**，见 §12 决定 5）。

**不做**：同步播放伴奏录音（多端同步播放延迟不一致，且有版权问题）。伴奏只能由领唱者本机播放、经麦克风带入。

**安全要点**：歌词版权——默认只允许房主自己输入的歌词，界面提示「请只使用有授权或公版的歌词」。

**验收**：领唱翻到第 2 段，另两台设备 1 秒内都显示第 2 段；领唱开音乐模式后，听众端能听到伴奏不被压掉。

### 5.3 读经室 `bible`

| 形式 | 流程 | 上麦 |
|---|---|---|
| 共读 | 主持带读：翻章 / 选节，跟随者自动翻到同一处（**已有**）；一人朗读，其他人跟着看 | 自由麦 |
| 轮流读经 | 主持定本章 → 大家排麦 → 系统按顺序把经节分给台上的人（每人 N 节）→ 读到谁，谁的那几节高亮，读完点「读完了」轮到下一位 | 排麦 |
| 背经接龙 | 主持选一段经文 → 隐藏经文 → 台上的人按顺序背一节 → 主持点「对」后显示该节 | 排麦 |

**功能**
- P0：轮流读经（经节分配 + 当前朗读者高亮 + 「读完了」）；麦位。
- P1：背经接龙；读经计划（今天读哪几章，复用议程）。

**验收**：轮读 1 章 31 节、3 人各 5 节：第 1 人点「读完了」后，所有设备高亮自动移到第 2 人的 6–10 节。

### 5.4 查经室 `study`（新）

**场景**：小组归纳查经、神学课后讨论。

**流程**：主持选经文段落 → 三步「观察 / 解释 / 应用」，每步一张问题卡（主持预先写或现场写）→
每张卡开始时大家安静读 2 分钟（共同计时）→ 申请上麦分享 → 下一张卡 → 结束时每人写一句「我的应用」（可选、可匿名，沿用分享墙）。

**功能**：P0 问题卡（复用议程：每张卡 = 一个议程项，带经文引用）+ 安静计时 + 麦位；P1 应用墙。

### 5.5 讲道室 `preaching`

| 形式 | 流程 | 上麦 |
|---|---|---|
| 讲道 / 讲座 | 主持开场 → 邀请讲员上 1 号麦 → 讲员讲（提纲同步：讲到第几点，听众端高亮）→ 问答环节（听众文字提问 + 投「我也想问」，主持选问题、可邀请提问人上麦）→ 结束祷告 | 仅邀请 → 问答时申请麦 |
| 见证会 | 主持开场 → 分享者排麦 → 每人限时 5 分钟 → 主持回应 / 带一句祷告 → 下一位 | 排麦 |

**功能**
- P0：讲台布局；讲章提纲同步（复用议程：每一点 = 一项）；文字提问 + 「我也想问」票数；见证会计时。
- P1：讲员本人录自己的讲道（**已有录音能力**，只录本机麦克风；录音期间全房显示「讲员正在录制自己的讲道」）。
- P2：讲道录音整理成讲章（AI 辅助须教授审核，延续 MarkItDown 评估的结论）。

**安全要点**：录音只录讲员本人、全房可见提示；不录听众与问答（P4）。

### 5.6 团契室 `fellowship`

| 形式 | 流程 | 上麦 |
|---|---|---|
| 圆桌交通 | 8 个麦位自由上下麦，像围坐聊天 | 自由麦 |
| 破冰话题 | 主持抽话题卡（「这周最感恩的一件事」「最近读到的一节经文」）→ 台上轮流回答 | 排麦 |
| 感恩分享 | 分享墙（**已有**）+ 上麦分享 | 申请麦 |

**功能**：P0 圆桌布局 + 自由麦；话题卡（内置 30 张，主持也可自写）；分享墙沿用。

### 5.7 灵修室 `devotion`（新）

**场景**：晨更、默想、晚祷。人少、安静、有引导。

| 形式 | 步骤（每步一个共同计时） |
|---|---|
| 晨更 | 诗篇朗读（3 分）→ 安静（3 分）→ 感恩祷告（排麦，每人 1 分）→ 一起读主祷文 |
| 默想读经（Lectio Divina） | 同一段经文读三遍，每遍后安静：① 读 → 安静 4 分 → 每人只说一个打动你的词或短语 ② 再读 → 安静 4 分 → 说说它对你说了什么 ③ 三读 → 安静 4 分 → 为右手边的人祷告（4–8 人为宜） |
| 省察祷告（Examen） | 感恩 → 求光照 → 回顾一天 → 认罪 → 展望（每步 2 分，全程不开麦也可以） |

**功能**：P0 引导步骤条（当前第几步、剩余时间，全房同步）+ 安静时段自动全员闭麦 + 经文自动显示；
P1 主持自定义步骤。安静时段结束有轻柔提示，不用刺耳铃声。

### 5.8 课堂答疑 `classroom`（新）

**场景**：神学课程的答疑时间、读书会。

**流程**：老师（房主或同工）坐主持位 → 学员文字提问 + 「我也想问」→ 老师选题回答，可邀请提问人上麦追问 → 计时小结。

**边界**：「教师角色」属于权限设计（BLOCKED A-06，RED），本期**不**引入教师角色，只用房主 / 同工。
与具体课程绑定（只有选课学员能进）属于权限 + 建表，第 2 期以后。

### 5.9 宣教分享 `mission`（新）

**场景**：宣教士回报禾场近况、为宣教工场代祷。AMAS 是宣教神学院，这是区别于其它语音 App 的特色房。

**流程**：主持开场 → 宣教士上麦分享（提纲同步）→ 代祷事项上墙（沿用代祷墙）→ 听众文字提问 → 一起为工场祷告（接力）。

**安全模式（本房默认开启）**：
- 进房必须有房间密码（或邀请链接）；房间卡片不能分享到校友圈；
- 不录音（讲员自录也关闭）；
- 台上的人可以用化名显示（只在本房显示，账号不变）；
- 代祷事项提醒「不要写真实地名、人名」。

> 这些都只在 App 内起作用，**挡不住有人用另一台设备录音**。界面上必须如实说明这一点。

> **实现说明（V-11b）**：密码为 6 位数字（普通房间 4 位）；开房 / 切成宣教分享 / 换密码都要先登记到服务器、服务器确认「有密码」才生效，登记不上就不开、不切、不换（不回落成只在本机的密码）。
> 聊天里的快捷开房不列宣教分享（那条路没有设密码这一步）。代祷墙沿用分享墙（匿名、举报、隐藏、删除），默认匿名。
> 「台上化名」（V-DEC5，2026-12-10 定，已做）：显示名仍只由服务器给——化名存在服务器内存、由服务器拼上「（化名）」标记、别人看不到头像；只在房主声明了安全模式的房间收；主持看到「化名（化名 · 真名）」；不能带职分称呼，过滤词照样过。在线名单、公屏署名、语音里的名字都换。

---

## 6. 通用功能规格

### 6.1 大厅（「房间」分页）

```
┌─────────────────────────────────┐
│ 语音房                    [+ 开房] │
│ [全部][祷告][敬拜][读经][讲道][团契]… │
│                                 │
│ ● 正在进行                        │
│ ┌─────────────────────────────┐ │
│ │ 🙏 周三晚祷告会     接力祷告   │ │
│ │ 主持 王弟兄 · 台上 3 · 在听 12 │ │
│ │ ○○○ 头像          [进入]     │ │
│ └─────────────────────────────┘ │
│ ● 公共房间（随时可进）              │
│   祷告室 · 敬拜室 · 读经室 …        │
│ ● 我建的 / 我加入过的               │
└─────────────────────────────────┘
```

- 「正在进行」：有人在线的房间，按在线人数排。数据来自服务器（§7.5 直播登记），**不再只读本机**。
- 台上人数、在线人数都是真数；拿不到就不显示，**不写假数字**。
- 有密码的房间显示锁；宣教分享房不出现在「正在进行」里（安全模式）。
- 第 2 期：「预约」（某时开播、提醒我）。

### 6.2 开房

三步：选主题 → 选聚会形式（每种带默认布局、上麦方式、计时）→ 填标题与公告、选「公开 / 密码」。
高级设置（可不改）：麦位数、上麦方式、每人发言时长。

### 6.3 房间页面

```
┌─────────────────────────────────┐
│ ←  周三晚祷告会 · 接力祷告   ⋯     │  标题 / 形式 / 更多
│ 议程：为宣教士祷告（2/5）  ⏱ 02:41 │  当前项 + 共同计时
│ ┌─────── 台上 ───────┐          │
│ │  (主持)  ①   ②   ③  │          │  麦位：头像 + 说话光环
│ │   ④    ⑤   ⑥   ⑦  │          │  闭麦图标 / 锁 / 空位「+」
│ └────────────────────┘          │
│ 排队：李姊妹 → 陈弟兄（主持可见全部）  │
│ ───── 主题区（随主题变）─────        │  代祷墙 / 歌词 / 经文 / 提纲 / 话题卡
│                                 │
│ ───── 公屏 ─────                  │  文字 + 回应气泡
│ [🙏][阿们][❤️]  [说点什么…]  [✋/🎤] │  底栏：回应 · 文字 · 举手或开关麦
└─────────────────────────────────┘
```

底栏右侧按钮随身份变化：听众 →「举手」/「已举手（取消）」；被邀请 →「上麦」；
台上 →「开麦 / 闭麦」+「下麦」；主持 → 另有「管理」（排队列表、全员闭麦、上麦方式）。

### 6.4 麦位与上麦（核心状态机）

**我的台上状态**

```
           举手(申请/排麦)          主持同意 / 轮到我
 listener ───────────────▶ queued ───────────────▶ invited ──我点「上麦」──▶ on_seat
    ▲  ◀── 取消举手 / 主持拒绝 ──┘                    │  ◀── 我婉拒 / 30 秒超时 ──┘     │
    │                                                                              │
    └────────── 我下麦 / 主持请下麦 / 离线超过 30 秒 / 计时结束（排麦） ◀──────────────────┘
 自由麦：listener ──点空麦位──▶ on_seat
```

规则：
1. **邀请必须本人接受**才上麦（不能把人「抱上麦」直接开声音——P3）。
2. 上麦后**默认闭麦**，本人点开才有声音。
3. 主持可以**闭**任何人的麦，**不能开**别人的麦。
4. 锁住的麦位任何人都坐不上；主持可把人移到其它空位。
5. 每人同时只能占一个麦位；离线（在线心跳超时）后自动下麦。
6. 排麦模式：主持点「下一位」，或当前发言人计时结束 30 秒后自动换人。
7. 台上满了：同意举手时提示「麦位已满」，可让人继续排队。
8. 所有操作带 `revision`；两个主持同时操作，后到的收到冲突并刷新（沿用祷告会的乐观并发）。

**谁能做什么**

| 操作 | 听众 | 台上 | 主持 |
|---|---|---|---|
| 举手 / 取消 | ✅ | — | — |
| 自由麦下坐空位 | ✅ | — | ✅ |
| 接受 / 婉拒邀请 | ✅（被邀请时） | — | — |
| 开关自己的麦 | — | ✅ | ✅（在台上时） |
| 下麦 | — | ✅ | ✅ |
| 邀请 / 同意 / 拒绝 | — | — | ✅ |
| 请某人下麦 / 闭某人的麦 / 全员闭麦 | — | — | ✅ |
| 锁 / 解锁麦位、换上麦方式、调计时、下一位 | — | — | ✅ |

### 6.5 语音

- 引擎：**LiveKit 自建**（开源、可自托管，前后端 SDK 已在依赖里）。Agora 代码保留但不启用（付费）。
- 听众拿到的令牌**不能发布音频**；上麦后服务器把该人的发布权限打开，下麦后立即关闭并停掉音轨（§7.4）。
- 服务器没配 LiveKit 时：麦位、排队、计时照常工作（变成「有秩序的文字 + 实体聚会辅助」），
  语音入口如实显示「语音暂未开通」。
- 音乐模式（敬拜领唱）：关闭回声消除、降噪、自动增益，开立体声与更高码率；只对开启的人生效；**提示戴耳机**。
- 后台：iOS 已声明后台音频；安卓补麦克风权限（§2），后台保活（前台服务）放第 2 期，需真机验证。
- 说话光环：来自 LiveKit 的说话检测，只在台上的麦位显示。

### 6.6 公屏文字与回应

- 文字：每条 ≤ 200 字；每人每 3 秒最多 1 条；服务器内存里保留每房最近 100 条，**不写数据库**、房间关闭即消失（P4）。
  进房能看到最近 100 条；主持可删除任一条；本人可删自己的。
- 回应：🙏 代祷中 · 阿们 · 哈利路亚 · ❤️ · 👏 · 🕊️ 平安。每人每秒最多 1 个；只显示飘动动画与「近 1 分钟 N 人」汇总，不计榜。
- 禁言：主持可对某人禁言本场（内存记录，离开房间仍有效直到本场结束）。
- 敏感词：**更正（V-06 实测）**——后端现有的 `content-safety` 只管图片类型与限流，**没有文字过滤**。本期只拦控制字符与改写文字方向的字符；
  过滤词（V-DEC4，2026-12-10 定：自建）：词表在 `backend/src/live/blockedWords.ts`，部署时可用 `BLOCKED_WORDS_FILE` 追加；忽略空格、标点、全角、大小写；公屏、提问、大厅标题和公告都过。初版刻意保守（不收见证里常见的词、不收政治类词）。拦下时告诉发送者，不静默吞掉。

### 6.7 共同计时

服务器保存 `startedAt + durationSec + label + 目标人`，各端自己倒数（不每秒推送）。
用于：接力祷告每人时长、安静祷告、灵修步骤、见证会、查经安静读经。到点只提示，不强制断麦（排麦模式的自动换人除外）。

### 6.8 提问（讲道 / 课堂 / 宣教）

听众写问题（≤ 140 字，可匿名）→ 其他人点「我也想问」→ 主持按票数看 → 标「已回答」或邀请提问人上麦。
本场结束即清空（内存），不写数据库。

### 6.9 治理与举报

| 工具 | 本期 | 说明 |
|---|---|---|
| 闭麦 / 请下麦 / 锁麦位 / 全员闭麦 | ✅ | 台上秩序 |
| 公屏删除 / 本场禁言 | ✅ | 内存记录 |
| 移出房间 | ✅ | 解除成员关系 + 本场禁止再进（内存）；内置公共房间同样适用 |
| 举报某人（语音 / 文字） | 第 2 期 | 需要新建举报表（App Store 1.2 要求可举报、可屏蔽）——**需 Enos 批准建表** |
| 长期拉黑 | 第 2 期 | 同上 |

### 6.10 诚实规则（必须守）
- 房间说明只写已接通的功能；语音没开通就说没开通。
- 在线人数、台上人数只显示服务器给的真数。
- 不伪造「主持邀请你上麦」之类的提示（旧版曾经这样做过，已删除，**不得回来**）。

---

## 7. 技术架构

### 7.1 总图

```
 手机 App（React + Capacitor）
   │  REST（Bearer）              SSE 失效通知（已有通道）           WebRTC 音频
   ▼                              ▼                                  ▼
 Express 后端 ──────────────────────────────────────────▶  LiveKit SFU（自建）
   ├─ 成员 / 在线 / 议程 / 共读 / 分享墙 ──▶ Postgres（已有表，不改）
   ├─ Stage 引擎（麦位 / 排队 / 计时 / 公屏 / 回应 / 提问）──▶ 进程内存（本期）
   ├─ 直播登记（哪些房间正在进行）─────────▶ 进程内存（本期）
   └─ 权限同步：上下麦 → LiveKit RoomService.updateParticipant / mutePublishedTrack
```

### 7.2 每样东西的唯一真相源

| 数据 | 真相源 | 持久 | 说明 |
|---|---|---|---|
| 谁能进房 | `app_room_members` | ✅ | 不变 |
| 谁在线 | `app_room_presence` | ✅ | 不变；Stage 用它判断「离线自动下麦」 |
| 麦位、排队、邀请、计时、上麦方式 | **Stage 引擎（内存）** | ✗ | 本场有效；后端重启 = 本场台上清空（等同「聚会中断，请重新上麦」） |
| 公屏、回应、提问、禁言 | Stage 引擎（内存） | ✗ | 刻意不落库（P4） |
| 议程 / 提纲 / 问题卡 | `prayer_sessions` + items | ✅ | 已有，通用 |
| 共读位置 | `room_reading_state` | ✅ | 已有 |
| 音频、说话检测 | LiveKit | ✗ | |
| 房间标题、主题、形式、公告 | 本期：建房者本机 + 直播登记（内存）；第 2 期：新表 | 部分 | 见 §9 |

**为什么本期放内存**：
1. 不需要改数据库（改库要 Enos 批准）；
2. 台上状态本来就只对「这一场」有意义，Clubhouse / X Spaces 也是房间结束即消失；
3. 后端目前**本来就只能单实例运行**（`realtimeDeploymentNote()` 已声明身份数据仍在本机 SQLite）。
   将来多实例时，把 `StageStore` 换成 Redis 或 Postgres 实现即可，接口不变。

### 7.3 Stage 引擎（后端，纯函数核心）

```ts
// backend/src/stage/engine.ts —— 不碰网络、不碰数据库，可完整单测
applyCommand(state: StageState, actor: Actor, cmd: StageCommand, now: number)
  → { ok: true, state: StageState, effects: StageEffect[] }
  | { ok: false, code: 'FORBIDDEN' | 'CONFLICT' | 'SEAT_TAKEN' | 'SEAT_LOCKED' | 'STAGE_FULL' | 'NOT_FOUND' | 'BAD_REQUEST' | 'RATE_LIMITED' }

Actor = { userId, isManager, displayName }
StageEffect = { kind: 'grantPublish' | 'revokePublish' | 'muteTrack', userId }
```

```ts
interface StageState {
  roomId: string;
  revision: number;
  config: { theme; format; layout; micMode: 'free'|'request'|'queue'|'invite'; seatCount; speakSeconds };
  hostSeat: { userId: string | null; muted: boolean };
  seats: Array<{ index: number; userId: string | null; locked: boolean; muted: boolean; joinedAt: number | null }>;
  queue: Array<{ userId: string; at: number }>;          // 举手 / 排麦顺序
  invites: Array<{ userId: string; seat: number | null; expiresAt: number }>;
  timer: { label: string; startedAt: number; durationSec: number; userId: string | null } | null;
  chatBanned: string[];          // 本场禁言
  removed: string[];             // 本场移出
}
```

命令清单（客户端统一 `POST /stage/commands`）：

| 命令 | 谁 | 说明 |
|---|---|---|
| `raise_hand` / `lower_hand` | 听众 | 进入 / 离开 queue |
| `take_seat {seat}` | 听众（自由麦）/ 主持（主持位） | |
| `leave_seat` | 台上本人 | |
| `invite {userId, seat?}` | 主持 | 生成 30 秒有效邀请 |
| `accept_invite` / `decline_invite` | 被邀请人 | 接受即上麦（默认闭麦） |
| `approve {userId}` / `deny {userId}` | 主持 | approve = 从 queue 移出并邀请 |
| `next_speaker` | 主持 | 排麦：请当前发言人下麦，邀请队首 |
| `remove_from_stage {userId}` | 主持 | |
| `set_muted {userId?, muted}` | 本人（开 / 关）；主持（只能关） | |
| `mute_all` | 主持 | |
| `lock_seat` / `unlock_seat {seat}` | 主持 | 锁住有人的麦位 = 先请下麦再锁 |
| `set_mic_mode {mode}` / `set_config {...}` | 主持 | |
| `start_timer {label, seconds, userId?}` / `stop_timer` | 主持 | |

另有不改 revision 的轻量通道：`chat`、`react`、`ask`、`upvote`、`delete_chat`、`ban_chat`。

### 7.4 语音权限同步（LiveKit）

1. **令牌**：`POST /api/rooms/:roomId/voice/token` 改为看 Stage：
   在台上 → `canPublish: true, canPublishSources: [MICROPHONE]`；不在台上 → `canPublish: false`。
   `canSubscribe: true`、`canPublishData: false` 不变。
2. **上麦**：引擎产出 `grantPublish` → 调 `RoomServiceClient.updateParticipant(room, identity, { permission })`，
   客户端收到 `stage` 事件后再打开麦克风。
3. **下麦 / 被请下麦**：`revokePublish` → 先 `updateParticipant(canPublish=false)`（LiveKit 会撤掉已发布的音轨），
   客户端同时自己停掉麦克风。
4. **主持闭麦**：`muteTrack` → `mutePublishedTrack`（服务端静音该音轨），客户端显示「主持已将你闭麦」。
5. LiveKit 没配置：效应只改 Stage 状态，不调 LiveKit；语音入口本来就不显示。
6. 调 LiveKit 失败：Stage 状态照常生效（下麦这类收紧权限的操作，客户端会自己停麦），失败写日志，不回滚。

### 7.5 直播登记（大厅「正在进行」）

`LiveDirectory`（内存）：房间第一次有人在 Stage 上活动时登记 `{roomId, theme, format, title, hostName, startedAt}`，
台上人数从 Stage 取，在线人数从 presence 取。全部人离开 10 分钟后注销。
`GET /api/rooms/live?theme=` 只返回**非密码房间**与调用者自己是成员的房间；宣教分享房（安全模式）不列出。
标题与主题由开房的人在第一次进房时上报（只有房主 / 同工能改），**只存内存**。

> **实现说明（V-12）**：非成员只看得到「没有密码、且房主开房时勾了『在大厅显示』」的房间——V-12 之前开的房没有这个选择，
> 房主从没同意被公开列出，所以默认不列给外人；成员看得到自己进过的房间（有密码也列）。主持名取 presence 里服务器给的名字，
> 主持不在线就不写。接口：`GET /api/rooms/live`、`PUT|DELETE /api/rooms/:roomId/live/profile`（backend/src/routes/directory.ts）。

### 7.6 实时通知

沿用 `GET /api/rooms/:roomId/stream`，新增一种事件名 `stage`（不写 `app_room_realtime_events`，
所以**不需要改数据库枚举**）：`{ revision }`。客户端收到后 `GET /stage` 拿完整状态（与现有「失效通知 + 回 REST」原则一致）。
公屏与回应量大，走同一流的 `live` 事件，直接带内容（它们本来就只在内存、只发给本房成员）。
断线重连后客户端先 `GET /stage` 与 `GET /live/recent` 全量刷新。

### 7.7 新增接口

| 方法 | 路径 | 守卫 | 说明 |
|---|---|---|---|
| GET | `/api/rooms/:roomId/stage` | 成员 | 完整 Stage + `me` 视角（我能做什么） |
| POST | `/api/rooms/:roomId/stage/commands` | 成员（命令内再判主持） | `{type, ..., expectedRevision?}` → 新 Stage 或错误码 |
| GET | `/api/rooms/:roomId/live/recent` | 成员 | 最近 100 条公屏 + 未结束的提问 |
| POST | `/api/rooms/:roomId/live/chat` | 成员 | 发文字 |
| POST | `/api/rooms/:roomId/live/react` | 成员 | 发回应 |
| POST | `/api/rooms/:roomId/live/questions` | 成员 | 提问；`/:id/upvote`、`/:id/answered` |
| GET | `/api/rooms/live` | 登录 | 大厅「正在进行」 |
| PUT | `/api/rooms/:roomId/live/profile` | 主持 | 本场标题 / 主题 / 形式（内存） |

错误码对用户的温和文案统一放在前端一张表里（与 `voiceErrors.ts` 同一做法）。

### 7.8 客户端结构

```
components/VoiceRoom/
  themes/catalog.ts        九种主题 × 聚会形式的定义（纯数据 + 单测）
  stage/useRoomStage.ts    拉 Stage、听 stage 事件、发命令、乐观并发重试一次
  stage/StageGrid.tsx      麦位网格（主持位 + 麦位）、说话光环、闭麦 / 锁标识
  stage/StageControls.tsx  底栏：举手 / 上麦 / 开关麦 / 下麦 / 管理
  stage/HostQueueSheet.tsx 主持的排队与管理面板
  stage/TimerBadge.tsx     共同计时
  live/useRoomLive.ts      公屏 / 回应 / 提问
  live/ChatPanel.tsx  live/ReactionLayer.tsx  live/QuestionsPanel.tsx
  formats/                 各聚会形式的主题区：PrayerChain、ReadingRotation、LyricsBoard、
                           SermonOutline、TopicCards、DevotionGuide、StudyCards …
  RoomShell.tsx            统一房间外壳（取代 VoiceRoomOverlay 里四间房各写各的部分）
```

`useRoomVoice` 增加一个输入：`canPublish`（来自 Stage）。不在台上时不显示开麦按钮、并保证本地麦克风关着。

### 7.9 移动端
- iOS：`NSMicrophoneUsageDescription` 与后台音频（`UIBackgroundModes: audio`）已有——没有它，App 一退后台麦克风就被静音 [79]。
- 安卓：补 `RECORD_AUDIO`、`MODIFY_AUDIO_SETTINGS`（本期）；后台保活需要前台服务，安卓 14 起必须声明 microphone 类型
  并申请 `FOREGROUND_SERVICE_MICROPHONE` [87]，可用 MIT 许可的 capawesome 前台服务插件 [88]（第 2 期，需真机）。
- 进房不申请麦克风权限；第一次上麦时才申请（P3）。

已知的 WebView 语音坑（第 2 期真机逐条验）：
1. WKWebView 的 getUserMedia 从 iOS 14.3 起才有，App 内自定义协议页面约 iOS 14.5 才修好 [77]——本 App 最低系统版本需 ≥ 14.5。
2. WKWebView 的音频在独立进程，原生层的 AVAudioSession 设置不一定管得到；iOS 16.4 起可用 `navigator.audioSession.type = 'play-and-record'` [81]，但有回归问题 [82]。
3. 蓝牙 / AirPods：拿到麦克风后外放中断、麦克风在内置与耳机间跳变 [83][84]。音乐模式与耳机组合要重点测。
4. iOS 18 上 WebRTC 远端音频自动播放受限，需 `mediaTypesRequiringUserActionForPlayback` 置空 [86]。
5. 不用 CallKit（与 WebView 里的 getUserMedia 冲突 [85]）。
6. 兜底：若 WebView 后台通话始终不稳，第 2 期写一个只管音频的薄原生插件（LiveKit Swift / Android SDK）。

### 7.10 部署与容量（需 Enos）
LiveKit 自建：Docker host 网络 + Redis；开放 UDP 50000–60000、7881/TCP，内置 TURN 走 TLS 443（穿透公司 / 学校网络）；
需要一个域名与受信证书 [62][63]。语音预设码率最高 24 kbps，单声道默认开 DTX（不说话不占流量）[59]。

容量估算（以压测为准）：服务器负载 ≈「台上人数 × 听众人数」个订阅。官方基准 16 核机器 10 人发言 + 3000 人在听时 CPU 约 80% [58]。
本设计台上最多 9 人（主持位 + 8 麦位）：9 × 500 = 4500 个订阅，估计 4–8 vCPU 足够；小组房 30 人全员可发言约 900 个订阅，很轻。
峰值出口带宽：3 人同时说 × 500 人 × 约 32 kbps ≈ 48 Mbps。
听众远超 500 人时（如全院大会），改用「台上 LiveKit + 台下只听的音频直播流」，第 3 期再议。

部署、域名、证书属于生产环境操作，**不在本期**。

---

## 8. 安全与合规清单

| 项 | 做法 |
|---|---|
| 麦克风 | 进房不申请；上麦才申请；下麦与离房必须停掉麦克风轨（已有 §19 纪律） |
| 谁能说话 | 服务器决定（令牌 + 权限同步），不是客户端自觉 |
| 主持不能替人开麦 | 引擎层禁止，测试钉死 |
| 录音 | 默认不录；讲员自录只录本人、全房提示；宣教安全模式全关 |
| 公屏 / 提问 | 只在内存；只发本房成员；内容安全检查；可删、可禁言 |
| 未成年人 | 本期不做一对一房；关怀室待政策（§12 决定 4） |
| 举报与拉黑 | App Store 1.2 要求；需新表 → 第 2 期 |
| 宣教安全 | 密码进房、不上大厅、不分享、不录音、化名；并**如实告知**挡不住外部录音 |
| 隐私最小化 | Stage 状态里只有内部 userId；显示名由客户端从在线列表取；不含 email、电话、代祷正文 |
| App Store 1.2（用户生成内容）| 上架前必须**同时**具备：内容过滤、举报并及时处理、屏蔽用户、公开联系方式 [94]。本期有过滤与本场移出；举报与屏蔽需第 2 期建表 → **公开上架前必须完成第 2 期** |
| 代祷数据 | 宗教信仰在中国《个人信息保护法》第 28 条属敏感个人信息，处理需单独同意 [98]；欧盟 GDPR 第 9 条同样是特殊类别 [99]。代祷内容只在房内、可匿名、不进搜索与推荐；建议第 2 期加「到期归档」 |
| 录音同意 | 美国约 11–12 个州要求全体同意才能录音 [97]。录音必须主持开启、全员可见红点、上麦前再提示（参照 Telegram [12]） |
| 未成年人 | 《未成年人网络保护条例》要求音视频社交服务设未成年人模式 [96]。建议：未成年人只能进有同工在场的房间，不开一对一 |
| 中国大陆 | 《互联网宗教信息服务管理办法》（2022-03-01 施行）对通过 App 提供宗教信息、直播礼拜等有许可与禁止性规定 [100]。是否对大陆用户开放语音房、是否按地区开关，**属法务与业务决定（§12 决定 7）**，本期不做任何地区判断 |

---

## 9. 分期与工作量

### 第 1 期（本轮，**不改数据库、不部署、不接付费服务**）

| 编号 | 内容 | 估计 |
|---|---|---|
| V-01 | 主题与聚会形式目录 `themes/catalog.ts`（9 主题、形式、默认布局） | 0.5 天 |
| V-02 | Stage 引擎（纯函数）+ 全部状态转换与权限矩阵单测 | 1.5 天 |
| V-03 | Stage 接口 + `stage` 实时事件 + 离线自动下麦 | 1 天 |
| V-04 | 语音令牌按台上身份发权限 + LiveKit 权限同步（未配置时跳过） | 1 天 |
| V-05 | 前端 `useRoomStage` + 麦位网格 + 底栏 + 主持面板 | 2 天 |
| V-06 | 公屏、回应、提问（内存）+ 前端 | 1.5 天 |
| V-07 | 共同计时 + 排麦自动换人 | 0.5 天 |
| V-08 | 祷告：接力祷告 / 安静祷告 | 1 天 |
| V-09 | 读经：轮流读经；敬拜：歌词同步 + 音乐模式 | 1.5 天 |
| V-10 | 讲道：提纲同步 + 问答；见证会 | 1 天 |
| V-11 | 团契话题卡；灵修引导；查经问题卡；宣教安全模式 | 2 天 |
| V-12 | 大厅「正在进行」+ 开房三步 | 1 天 |
| V-13 | 安卓麦克风权限；房间说明按新功能更新 | 0.5 天 |
| 合计 | | **约 15 个工作日** |

### 第 2 期（需 Enos 批准：建表 + 部署 LiveKit）
房间资料持久化（标题 / 主题 / 公告 / 预约）· 预约与开播提醒 · 举报与拉黑 · 代祷「已蒙应允」·
LiveKit 部署与 webhook（有人掉线即时下麦）· 安卓前台服务 · 三台真机验收。约 10–12 个工作日 + 部署。

#### 第 2 期实现状态（2026-12-10）

代码都在分支 `csc/2026-12-09`，每项一个提交，前后端测试全绿。**表都还没建**：建表 SQL 是草稿
`docs/operations/patches/0028_voice_room_phase2.sql`（五张表，未执行）。表没建时功能不会假装能用——接口回「还没开通」，界面照实说或不显示。

| 编号 | 内容 | 代码 | 还差什么 |
|---|---|---|---|
| P2-01…03 | 举报（语音 / 公屏 / 提问 / 其他）、本机屏蔽、主持拉黑（1 / 7 / 30 天 / 一直）、主持看举报与黑名单、被拒进房当面说清楚 | ✅ | 建表（`app_room_reports`、`app_room_bans`）；本机屏蔽不靠表，现在就能用 |
| P2-04 | 过滤词（自建词表，公屏 / 提问 / 大厅标题公告 / 预约名称 / 感恩的话都过；命中拦下并告诉发送者） | ✅ | 无（词表可由部署时的 `BLOCKED_WORDS_FILE` 追加） |
| P2-05 | LiveKit 自建上线步骤 + 掉线即时下麦回调 | ✅ 文档与接口 | Enos 买服务器、域名、证书并按 `docs/deploy/livekit-self-host.md` 部署 |
| P2-06 | 宣教分享房台上化名（带「化名」标记、只在本房、主持看得到真实账号） | ✅（内存） | 无 |
| P2-07 / 08 | 预约：主持排期（宣教分享强制不上大厅）、大厅「即将开始」、加到日历（.ics，提前 10 分钟提醒，不靠推送） | ✅ | 建表（`app_room_schedules`） |
| P2-09 | 房间资料持久化：成员进房看主持现在的标题与公告；服务器重启不丢 | ✅ | 建表（`app_room_profiles`）；没建时照旧用卡片上的资料 |
| P2-10 | 代祷「已蒙应允 / 已归档」，为它祷告过的人看到「一起感恩」 | ✅ | 建表（`app_prayer_share_states`）——这张表在 §12 决定 2 原文里，但 12-10 决定记录只列了四张，**需 Enos 单独确认**；没建时按钮不出现 |
| P2-11 / 12 | 讲员自录：主持先打开「允许讲员自录」；只录本人麦克风、只存本机不上传；全房可见「正在录制」；上麦前再提示；下麦即停；宣教分享不许录 | ✅ 代码，**默认关闭** | 12-10 决定记录是「讲员自录保持现状、不用做」——做多了，已改为默认关闭（服务器设 `VOICE_SELF_RECORDING=on` 才出现）。要不要开由 Enos 定（BLOCKED V-DEC6）；开了还要真机验 |
| P2-13 | 代祷到期归档：发出超过 90 天自动收起（不删） | ✅ | 无 |
| P2-14 | 举报框写明「情况严重可直接写信给学院」+ 学院邮箱 | ✅ | 学院邮箱本身仍待确认（`content/school.ts`） |
| — | 安卓前台服务（后台保活） | 未做 | 需要新原生插件与真机，本机没有 Android SDK（BLOCKED T-023） |
| — | 三台真机验收 | 未做 | 需要真机、LiveKit 与账号（BLOCKED T-031） |

录音的口径（决定记录第 4 行）：「全体台上同意后的聚会录音」暂不允许（没做）；讲员自录「保持现状、不用做」——代码已写但默认关闭，等 Enos 决定。

### 第 3 期（需政策决定）
守望祷告时段认领 · 关怀室（一对一）· 经同意的聚会录音与回放 · 字幕（本机语音转文字）· 分组讨论（小房间）。

---

## 10. 测试与验收

| 层 | 内容 |
|---|---|
| 引擎单测 | 每条命令 × 每种角色 × 每种上麦方式；revision 冲突；离线下麦；排麦自动换人；主持不能开别人的麦 |
| 接口测试 | 后端 smoke：非成员 403、听众发主持命令 403、两个主持并发、Stage 事件只发本房 |
| 令牌测试 | 听众令牌 `canPublish=false`；上麦后重新取令牌为 true；LiveKit 调用被替身记录 |
| 前端测试 | 每种身份看到的按钮；被邀请时出现「上麦」；被请下麦时麦克风关闭；断线后全量刷新 |
| 诚实测试 | 语音未开通时不显示开麦；没有数据时不显示人数 |
| 真机验收（第 2 期） | 3 台设备：举手 → 同意 → 上麦 → 说话 → 主持闭麦 → 请下麦，系统麦克风指示灯随之亮灭 |

---

## 11. 与现有代码的迁移

1. 祷告室 `PrayerRoomPanel` 保留，只在上方加入 `StageGrid` 与新底栏；原「加入语音 / 开关麦」改由 Stage 驱动。
2. 其余四间与新主题统一用 `RoomShell`；`VoiceRoomOverlay` 只保留外壳、弹窗与读经相关逻辑，逐步拆薄。
3. 旧的内置房间 id（`prayer_room` 等）不变；用户自建房间 id 不变。
4. `Room.type` 增加 `study | devotion | classroom | mission`（`care` 第 3 期）。分享出去的房间卡片：
   旧版本 App 收到不认识的类型会不画卡片（`fromSharedRoom` 已是这样），不会崩。

---

## 12. 需要 Enos 决定的事

> **2026-12-10 已定**（Enos：「按你说的定」，逐条见 [docs/csc/decisions-2026-12-10-voice.md](../csc/decisions-2026-12-10-voice.md)）：1 自建；2 批准（SQL 由 Enos 执行）；3 暂不允许；4 先不做；5 先只许自己输入；6 待 Enos 点名；7 待法务。宣教房化名按 §5.9 的条件放开；过滤词表自建。

| # | 决定 | 建议 | 不决定的影响 |
|---|---|---|---|
| 1 | LiveKit 自建（一台 VPS + 域名 + 证书）还是 LiveKit Cloud（按用量付费） | 自建 | 没有真实语音，只有麦位秩序与文字 |
| 2 | 批准第 2 期建表：房间资料、预约、举报、拉黑、代祷已蒙应允 | 批准 | 大厅标题只在本场有效；没有举报（影响上架审核） |
| 3 | 录音政策：讲员自录（本期 P1）之外，是否允许「全体台上同意」后的聚会录音 | 暂不允许 | 无 |
| 4 | 关怀室（一对一）与未成年人政策 | 先不做一对一 | 无 |
| 5 | 敬拜歌词：只允许房主自己输入，还是建内置公版圣诗库（需逐首核版权） | 先只许自己输入 | 敬拜室没有内置歌词 |
| 6 | 五个公共房间各至少 2 位同工（现有检查表） | 先定人 | 公共房间无人主持，只能自由麦 |
| 7 | 语音房对哪些地区的用户开放（涉及中国大陆宗教信息管理规定，§8） | 请法务意见后定 | 本期代码不做地区判断；正式上线前必须定 |

---

## 附录 A · 错误码与文案

| 码 | 文案 |
|---|---|
| FORBIDDEN | 这一步需要主持来操作 |
| CONFLICT | 房间刚有变化，已为你刷新，请再试一次 |
| SEAT_TAKEN | 这个麦位刚被别人坐了 |
| SEAT_LOCKED | 这个麦位已锁定 |
| STAGE_FULL | 麦位已满，你还在排队中 |
| NOT_FOUND | 邀请已过期 |
| RATE_LIMITED | 说得太快了，歇一下再发 |
| REMOVED | 你已被主持移出本场聚会 |

## 附录 B · 默认值

邀请有效 30 秒；离线 30 秒自动下麦；排麦计时到后 30 秒换人；公屏每房 100 条、每人 3 秒 1 条、200 字；
回应每人每秒 1 个；提问 140 字、每场最多 50 个；直播登记在全部人离开 10 分钟后注销。

## 附录 C · 话题卡（团契破冰，内置 30 张的前 10 张）

这周最感恩的一件事 · 最近读到哪一节经文 · 一首最近常唱的诗歌 · 这周哪里需要代祷 · 第一次认识主的经过 ·
最近一次被弟兄姊妹帮助 · 这周学到的一件新事 · 想对十年前的自己说什么 · 最近一次经历神的信实 · 下周最期待的一件事

## 附录 D · 第 2 期建表草案（**仅草案，未执行**，需 Enos 批准）

```sql
-- 房间资料（标题 / 主题 / 形式 / 公告 / 安全模式）
create table public.app_room_profiles (
  room_id text primary key references public.app_rooms(id) on delete cascade,
  theme text not null, format text not null, title text not null, announcement text,
  safety_mode boolean not null default false, updated_by uuid not null, updated_at timestamptz not null default now()
);
-- 预约
create table public.app_room_schedules (
  id uuid primary key default gen_random_uuid(), room_id text not null references public.app_rooms(id) on delete cascade,
  starts_at timestamptz not null, title text not null, created_by uuid not null, created_at timestamptz not null default now()
);
-- 举报（语音 / 公屏 / 提问）
create table public.app_room_reports (
  id uuid primary key default gen_random_uuid(), room_id text not null, target_user_id uuid not null,
  reporter_user_id uuid not null, kind text not null check (kind in ('voice','chat','question','other')),
  reason text not null, status text not null default 'open', created_at timestamptz not null default now(),
  unique (room_id, target_user_id, reporter_user_id)
);
-- 房间黑名单
create table public.app_room_bans (
  room_id text not null references public.app_rooms(id) on delete cascade, user_id uuid not null,
  banned_by uuid not null, until timestamptz, created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
```

## 附录 E · 参考资料（2026-12-09 调研，正文方括号编号对应）

[1] allthings.how/how-to-change-or-disable-raise-hand-feature-in-clubhouse/ · [2] allthings.how/how-to-start-a-room-in-clubhouse ·
[3] techcrunch.com/2021/09/30/clubhouse-adds-clips-replays-… · [5] help.x.com/en/using-x/spaces-hosting ·
[7] support.discord.com/hc/articles/1500005513722 · [11] telegram.org/blog/voice-chats · [12] telegram.org/blog/voice-chats-on-steroids ·
[13] telegram.org/blog/payments-2-0-scheduled-voice-chats · [15] www-sg.tencentcloud.com/zh/document/product/647/77562 ·
[16] cloud.tencent.com/document/product/647/124974 · [17] damodev.csdn.net/6880a4eabb9d8e0ecec2b003.html ·
[18]–[26] 各 App 的 App Store 页面（TT 语音 id1012317813、鱼耳 id1376410848、hello id885737901、荔枝 id1093693053、Yalla id1091902866 等）·
[27] help.hallow.com/en/articles/3949390 · [28] help.hallow.com/en/articles/10618520 · [29] intercom.help/hallow-inc/en/articles/9456778 ·
[30] apps.apple.com/us/app/bible/id282935706 · [31] bible.com/prayer · [32] bible.com/refresh · [33] faith.tools/app/pray-com ·
[35] apps.apple.com/app/lectio-365/id1483974820 · [37] churchonlineplatform.com/features · [38] online.church/features ·
[39] apps.apple.com/us/app/id6503560893 · [41] apps.apple.com/app/id1406257551 · [43] signup.24-7prayer.com/PrayerRoomFAQs ·
[44] 24-7prayer.com/prayer-room-help/ · [46] exeter.anglican.org/?p=28052 · [47] rca.org/lectio-divina ·
[48] fgcquaker.org/fgcresources/religious-education/adapting-lectio-divina/ · [49] beliefnet.com/…/how-to-practice-lectio-divina.aspx ·
[53] chinachristiandaily.com/article/9057 · [55] 守望认领表样例（Google 表单）·
[58] docs.livekit.io/transport/self-hosting/benchmark/ · [59] github.com/livekit/client-sdk-js/blob/main/src/room/track/options.ts ·
[61] docs.livekit.io/intro/basics/rooms-participants-tracks/participants/ · [62] docs.livekit.io/transport/self-hosting/deployment/ ·
[63] docs.livekit.io/transport/self-hosting/ports-firewall/ · [77] bugs.webkit.org/show_bug.cgi?id=220184 ·
[79] developer.apple.com/forums/thread/689182 · [81] developer.mozilla.org/en-US/docs/Web/API/Audio_Session_API ·
[82] bugs.webkit.org/show_bug.cgi?id=264473 · [83] bugs.webkit.org/show_bug.cgi?id=252175 · [84] bugs.webkit.org/show_bug.cgi?id=259777 ·
[85] developer.apple.com/forums/thread/767949 · [86] developer.apple.com/forums/thread/764453 ·
[87] developer.android.com/develop/background-work/services/fgs/service-types · [88] capawesome.io/plugins/android-foreground-service/ ·
[89] github.com/livekit-examples/livestream · [90] github.com/benawad/dogehouse · [91] dogehouse …/room_permission.ex ·
[92] github.com/jam-systems/jam · [93] github.com/jech/galene/blob/master/galene.md ·
[94] developer.apple.com/app-store/review/guidelines/ · [96] gov.cn/zhengce/202310/content_6912391.htm ·
[97] justia.com/50-state-surveys/recording-phone-calls-and-conversations/ · [98] cac.gov.cn/2021-08/20/c_1631050028355286.htm ·
[99] gdpr-info.eu/art-9-gdpr/ · [100] gov.cn/zhengce/2021-12/20/content_5728896.htm

技术选型对比（LiveKit / mediasoup / Janus / Jitsi / Pion / 网状直连 / 付费云）的完整表格在调研原稿里，结论已写进 §6.5、§7.10：
主选 **LiveKit 自建**（Apache-2.0）；备选 Janus AudioBridge（服务器混音，弱网友好，但 GPL）或 mediasoup（需自写信令）；
付费云（Agora / 腾讯 TRTC / ZEGO，约 0.99 美元每千参与者分钟、每月 1 万分钟免费）只在 Enos 批准后考虑。
