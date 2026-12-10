# BLOCKED.md — 需要 Enos / Luna 介入的事项
（Claude 追加，处理完由 Enos 打勾或删除）

格式：
- [ ] <任务ID> | <级别 RED/YELLOW/UNCLEAR> | <一句话问题> | <需要谁做什么> | <时间>
- [x] T-005 | YELLOW | 后端测试套与 npm run test:regression 起不来：better-sqlite3 原生模块按旧 Node ABI 编译（NODE_MODULE_VERSION 127 vs 137，ERR_DLOPEN_FAILED） | 需 Enos 批准执行 `npm rebuild better-sqlite3`（涉及装/重编依赖），在那之前这两条只能记 NOT_RUN | 2026-09-14 （10-26 已解决：按 lockfile 重装后原生模块可用，backend 340/340）
- [x] QUEUE | UNCLEAR | CSC_AUTONOMOUS_QUEUE.md 的 T-001…T-008 已全部完成，队列清空 | 需 Luna 补新任务 | 2026-09-14 （10-26 已过期：之后已补 T-009…T-034）
- [x] QUEUE | UNCLEAR | CSC_AUTONOMOUS_QUEUE.md 完成 T-015 后只剩 T-016 一条未完成（少于 2 条） | 需 Luna 补新任务；Claude 继续做 T-016 | 2026-09-15 （10-26 已过期：见下条更正）
- [x] T-012/T-015 | YELLOW | 工作区 android/gradle/wrapper/gradle-wrapper.properties 被改成 gradle-8.9-bin（未提交，09-15 09:35 改写），实跑报「Minimum supported Gradle version is 8.13」 | 需 Enos/Luna 决定保留还是丢弃该改动；CSC 未动它 | 2026-09-15 （10-26 已解决：wrapper 已入库为 gradle-8.14.3-all；10-26 Android Studio 改成 9.7.1 的改动已撤回）
- [x] QUEUE | 更正 | 上面「完成 T-015 后只剩 T-016 一条」一条不成立：Luna 已补 T-017…T-024（随 8d1861b 入库），无需补货，可直接删除该条 | Luna | 2026-09-15 （10-26 已处理）
- [x] QUEUE | UNCLEAR | 完成 T-023 后队列只剩 T-024 一条未完成（少于 2 条） | 需 Luna 补新任务；Claude 继续做 T-024 | 2026-09-15 （10-26 已过期）
- [ ] T-023 | YELLOW | 本机缺完整 Xcode 与 Android SDK（JDK 也只有 25），iOS / Android 原生构建与真机验证只能记 NOT_RUN | 需 Enos 决定是否在本机安装 Xcode、Android SDK、JDK 21 | 2026-09-15 （10-26 部分解决：Xcode 27.0 已装并首次编出 iOS（C-023）；Android SDK 与 JDK 21 仍缺，未决）
- [x] QUEUE | UNCLEAR | T-009…T-024 已全部完成，队列清空（checkpoint 报告 docs/csc/checkpoint-2026-09-15.md） | 需 Luna 补新任务 | 2026-09-15 （10-26 已过期）
- [x] QUEUE | UNCLEAR | 完成 T-031 后队列只剩 T-032 一条未完成（少于 2 条） | 需 Luna 补新任务；Claude 继续做 T-032 | 2026-09-16 （10-26 已过期）
- [ ] T-031 | UNCLEAR | 真机验收 9 项全部 NOT_RUN：缺真机、Supabase staging 凭据与测试账号、LiveKit 凭据、SMTP、Apple 账号/APNs key、本机构建工具 | 需 Enos 按 docs/csc/device-acceptance-prereqs-2026-09-16.md §3 提供或决定 | 2026-09-16
- [x] QUEUE | UNCLEAR | T-025…T-032 已全部完成，队列清空（checkpoint 报告 docs/csc/checkpoint-2026-09-16.md；test:regression 仍有 rooms-render 50/51 未处理，建议立任务） | 需 Luna 补新任务 | 2026-09-16 （10-26 已过期；rooms-render 50/51 已由 C-001 修复）
- [ ] A-01 | RED | 学院事实还没确认：教务邮箱 admin@amas.hk、官网、首页 200+/3000+/20+、认证的说法、学分、是否有 Ph.D. | 需 Enos 改 content/school.ts（或把正确说法告诉 Claude） | 2026-12-04
- [ ] A-02 | RED | 隐私政策与用户协议没有正文，上架前必须有 | 需 Enos 把文本放进 content/legal.ts，最好先给法律顾问看 | 2026-12-04
- [ ] A-03 | RED | 新注册的账号没有学员身份，登录后发帖、祷告、同步都会被服务器拒绝 | 需 Enos 决定开通方式（建议：注册即访客，录取后由教务升级），并批准账号权限改动 | 2026-12-04
- [ ] A-04 | RED | Gemini 密钥以前可能被打进过安装包 | 需 Enos 作废旧密钥、换新的，只放在服务器上 | 2026-12-04
- [ ] A-05 | RED | 要新建数据表才能做：聊天、动态举报与屏蔽、作业与成绩、证书、同意记录、图书的文件字段、删除账号 | 需 Enos 批准数据库变更 | 2026-12-04
- [ ] A-06 | RED | 认证与权限改动：修改密码、忘记密码（还要确认重置邮件的发信设置）、管理员删帖、动态登录后才能看、录音与语音令牌核对归属、教师与导师角色、上线自检多查 Supabase 与 APP_SECRET | 需 Enos 批准 | 2026-12-04
- [ ] A-07 | RED | 学员身份表和上传的图片、讲义都存在服务器本机磁盘，磁盘重置就全部丢失 | 需 Enos 提供持久存储与备份的环境 | 2026-12-04
- [ ] A-08 | RED | 线上打包要设两个地址：VITE_API_BASE_URL（后端）、VITE_PUBLIC_WEB_URL（课程分享链接）。这台电脑的 .env.local 现在指向局域网 192.168.1.107 | 需 Enos 给出正式地址 | 2026-12-04
- [ ] A-09 | RED | 以前自动上传到服务器的口袋神学反思还留在服务器上，App 里曾写「不上传」 | 需 Enos 批准清除线上数据 | 2026-12-04
- [ ] A-10 | RED | 语音房间没有声音，要在 LiveKit 与 Agora 之间选一家并付费开通 | 需 Enos 选定 | 2026-12-04 （12-10：定 LiveKit 自建，见 V-DEC2）
- [ ] A-11 | YELLOW | AI 的教义与牧养界线是默认版本（backend/src/ai/policy.ts），还没有学院审定；AI 语音牧师在那之前保持关闭 | 需学院审定 | 2026-12-04
- [ ] A-12 | UNCLEAR | 图书、诗歌、和合本在 App 里提供全文或录音的版权范围；App 是否面向中国大陆发布 | 需 Enos 确认（后一项请问法律顾问） | 2026-12-04
- [ ] A-13 | UNCLEAR | 内容待提供：课节正文与录音、口袋神学 8 节「敬请期待」、图书、诗歌。写法见 content/README.md | 学院提供 | 2026-12-04
- [ ] A-14 | YELLOW | 这台电脑的 Xcode 升级后还没装完组件，模拟器起不来（编译没问题） | 需 Enos 打开一次 Xcode，按提示输入电脑密码安装组件 | 2026-12-04
- [x] V-DEC1 | RED | 语音房 2.0 第 2 期要建 4 张表：房间资料、预约、举报、屏蔽（草案见 docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md 附录 D，未执行）。举报与屏蔽是 App Store 1.2 的上架硬要求 | 需 Enos 批准建表 | 2026-12-09 （12-10 Enos「按你说的定」= 批准。Claude 只写建表 SQL 草稿 docs/operations/patches/0028_*.sql 与代码；**在库里执行仍需 Enos 手动**，见下条 P2-SQL）
- [ ] V-DEC2 | RED | 补充 A-10：设计建议 LiveKit 自建（开源免费；一台 4–8 核 VPS、域名、证书；容量估算见设计文档 §7.10）。第 1 期麦位、排队、计时不依赖它，照常开发 | 需 Enos 选定并提供服务器 | 2026-12-09 （12-10 Enos 定：自建。Claude 准备部署包；**买服务器、域名、证书、上线仍需 Enos**）。上线步骤已写好：docs/deploy/livekit-self-host.md（官方生成器 + 掉线即时下麦回调 + 端口 + 环境变量 + 检查与退回）
- [ ] V-DEC3 | UNCLEAR | 语音房政策四项：录音政策、一对一关怀室与未成年人、敬拜歌词版权、五个公共房间的同工人选（设计文档 §12 决定 3–6）。地区开放沿用 A-12 | 需 Enos 决定 | 2026-12-09 （12-10 Enos 按建议定：暂不录音、先不做一对一、歌词只许自己输入；**五个公共房间的同工人选仍需 Enos 点名**，Claude 不自动指派）
- [x] V-DEC4 | UNCLEAR | 公屏 / 提问的文字过滤词表：后端目前没有任何文字敏感词过滤（只拦控制字符与改写方向字符）。已留插口 backend/src/live/store.ts 的 TextFilter；词表来源（自建 / 第三方 / 不做）与命中后的处理要 Enos 定。App Store 1.2 要求「过滤不当内容」，与 V-DEC1 的举报屏蔽一起是上架前必须补的 | 需 Enos 决定 | 2026-12-09 （12-10 Enos 按建议定：与举报一起做——自建词表，命中就拦下并告诉发送者）
- [x] V-DEC5 | RED | 宣教分享房「台上化名」（设计文档 §5.9）：要放开「显示名只从服务器读取」（SEC-2）——由用户自填本房显示名，有冒充他人（如自称某牧师）的风险。建议：化名一律带「化名」标记、只在本房、主持仍能看到真实账号，且只在宣教分享房开放。安全模式其余各项（6 位密码先登记服务器、不能分享到校友圈、不能取消密码、代祷墙提醒、如实说明挡不住另一台设备录音）已做（V-11b） | 需 Enos 决定是否放开 | 2026-12-09 （12-10 Enos 按建议定：放开，但带「化名」标记、只在宣教分享房本房、主持看得到真实账号）
- [ ] V-DEC6 | UNCLEAR | 讲员自录做多了：12-10 决定记录（docs/csc/decisions-2026-12-10-voice.md 第 4 行）是「讲员自录保持现状、不用做」，Claude 却按设计文档 §5.5 P1 做了（P2-11 / P2-12：主持先开、只录本人麦克风、只存本机不上传、全房可见「正在录制」、上麦前再提示、宣教分享不许录）。已改为**默认关闭**：服务器不设 VOICE_SELF_RECORDING=on 就拒绝，界面不出现入口与开关，所以现在的行为与决定一致 | 需 Enos 决定：开通（设环境变量，之后真机验）/ 保持关闭 / 删掉这部分代码 | 2026-12-10
- [ ] P2-SQL | RED | 语音房第 2 期建表 SQL 草稿已写好：docs/operations/patches/0028_voice_room_phase2.sql（12-10 晚更新为**五张表**：房间资料、预约、举报、拉黑、代祷状态。⚠ 第五张 app_prayer_share_states（代祷「已蒙应允 / 归档」）出自设计文档 §12 决定 2 原文，但 12-10 决定记录只列了前四张——请 Enos 单独确认；不批准就删掉草稿里那一段不执行，功能保持「还没开通」（按钮不出现）；最后一节「开 RLS、不建 policy、收回 anon/authenticated 表权限」是权限改动，需审查）。未执行；表没建时：举报 / 拉黑 / 预约 / 已蒙应允的接口如实回 503「还没开通」，房间资料读当没存过、写当没存上，大厅「即将开始」整块不显示 | 需 Enos 审查后在 Supabase 执行 | 2026-12-10
