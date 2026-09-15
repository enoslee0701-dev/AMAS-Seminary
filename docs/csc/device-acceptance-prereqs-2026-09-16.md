# 真机验收 · 前置依赖与 NOT_RUN 清单（T-031）

- 时间：2026-09-16，分支 `csc/2026-09-14`
- 做法：汇总仓库里已有的真机验收清单，逐项核对前置依赖在本机 / 当前环境是否具备。
  **没有**构建、安装、发布，没有连接任何真实服务，没有读写任何真实数据。
- 本机工具链现状见 `mobile-build-prereqs-2026-09-15.md`（T-023）与 `android-wrapper-review-2026-09-16.md`（T-028）。

## 1. 共同前置（所有真机验收都卡在这里）

| 依赖 | 需要什么 | 当前状态 |
|---|---|---|
| 可安装的 App 包 | Android debug APK / iOS 模拟器或签名包 | ❌ 本机无 Android SDK、无完整 Xcode；工作区 wrapper 8.9 过不了 AGP 版本检查 |
| 真实设备 | 至少两台（语音互听需两台、不同账号） | ❌ 无 |
| Supabase staging | project URL、anon key、service-role key | ❌ MISSING（`docs/operations/APP-STAGING-RUNBOOK.md` §9）；本机根目录与 `backend/` 都只有 `.env.example` |
| 真实测试账号 | 至少两个已 provision 的 AMAS 账号 | ❌ 依赖 staging |
| 可访问的后端 | 真机能连到的 staging 后端地址 | ❌ 无托管、无 staging 域名 |
| 发布签名 | Android keystore / Apple Team | ❌ 工程里无 `signingConfigs`、无 `DEVELOPMENT_TEAM`（凭据属 RED，CSC 不涉及） |

## 2. 各验收项

| # | 验收项 | 来源清单 | 额外前置 | 自动化已覆盖的软件侧 | 状态 |
|---|---|---|---|---|---|
| 1 | **语音双向互听**（A 开麦 B 听见、B 开麦 A 听见） | `docs/PRAYER_VOICE_DEVICE_ACCEPTANCE.md` 第 3、4 项；`PRAYER_ROOM_BACKLOG.md` B-2 | LiveKit URL / KEY / SECRET（后端）、`VITE_VOICE_TRANSPORT=livekit`、两台真机、麦克风 | `voiceTransport*.test.ts`、`voiceReleaseGuard.test.ts`、`voiceErrorsBoundary.test.ts`；T-029 验证了未配置时 503 降级 | **NOT_RUN** —— 无 LiveKit 凭据、无真机。按清单结论必须保持 `BLOCKED` |
| 2 | 麦克风 cleanup（系统指示灯熄灭，P0） | 同上；`PRAYER_VOICE_PHASE4BR_REPORT.md` | 同 1；必须肉眼看设备 | 只能证明 cleanup 被调用（代码日志不能替代） | **NOT_RUN** |
| 3 | Leave Room 后语音连接被 eviction | 同上第 27 项 | 同 1 | 后端 `voiceEviction.ts` 有调用路径 | **NOT_RUN** |
| 4 | Wi-Fi ↔ 4G 切换、长时间断网后 realtime 与语音恢复 | `PRAYER_REALTIME_PHASE3_REPORT.md`；`PRAYER_VOICE_PHASE4_REPORT.md` §15 | 真机 + 可切换网络 + staging 后端 | T-020 `prayerRealtimeReconnect.test.tsx`（重连游标、单流、60s 看门狗）、T-025 离线归一化 | **NOT_RUN** —— 只在浏览器 / 假流验证过 |
| 5 | 真实多人房间（两个真实账号同房） | `CURRENT_STATE.md`「真实多人房间 NOT_RUN」 | staging + 两个账号（不一定要真机） | 回归脚本在假 Supabase 上跑三端 presence | **NOT_RUN** |
| 6 | Android 密码找回 deep link（三态唤起、session、replay / expired、弱网、日志不泄露凭据） | `docs/ANDROID_BUILD_ENV.md` §6；`docs/AUTH_DEEP_LINK_SETUP.md` | 真实 Android 构建、真机、自有 SMTP 与真实收信邮箱、（App Links 时）域名关联 | `recoveryDeepLink.test.ts`（路由前 5 条）、`androidDeepLinkPreflight.test.ts`（routing-only） | **NOT_RUN** —— 且 runbook 明确在拿到真机与域名前不得写 `DEEPLINK VERIFIED` |
| 7 | iOS 密码找回 deep link | `docs/operations/AUTH-production-auth-config.md` §7 | 完整 Xcode、Apple Team 签名、真机、SMTP | 同 6（scheme 路由共用） | **NOT_RUN** —— 且「若纳入首发」尚未决定 |
| 8 | iOS 推送通知（真实到达） | `README.md`「推送通知设置 (iOS)」 | Apple Developer 账号、APNs `.p8` key、Xcode 手动加 Push capability、真机（模拟器收不到真实 APNs） | `pushIdentityLifecycle.test.ts`、`pushUnregisterSemantics.test.ts`；后端未配 APNs 时走 stub | **NOT_RUN** —— 且后端发送仍是 scaffold |
| 9 | Android 安装后 `adb` 识别真机 | `docs/ANDROID_BUILD_ENV.md` §4 第 12 项 | Android SDK platform-tools、USB 调试 | —— | **NOT_RUN**（09-03 在 Windows 上也是「未满足」） |

## 3. 解锁顺序（互不阻塞，拿到哪项解锁哪项）

1. **本机能构建**：丢弃工作区 wrapper 8.9 改动（Enos / Luna 决定）→ 安装 Android SDK + JDK 21 → `npm run build && npx cap sync android` → debug APK。解锁 #9，并为 #1–#4、#6 提供安装包。
2. **Supabase staging 凭据 + 两个测试账号**：解锁 #5，并是 #1、#4、#6、#7 的前提。
3. **LiveKit 凭据 + 两台真机**：解锁 #1–#3（先做最短的双向互听，约 2 分钟）。
4. **SMTP + 真实收信邮箱**（+ 域名关联）：解锁 #6、#7。
5. **Apple Developer 账号 + APNs key + 完整 Xcode**：解锁 #7、#8。

以上每一项都涉及账号、凭据或装工具，需 Enos 提供或决定；CSC 在拿到之前只能保持 NOT_RUN，
且**不得**把自动化或模拟器结果写成真机 PASS。
