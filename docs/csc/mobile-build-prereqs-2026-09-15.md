# 移动端构建前置条件 · 本机限制盘点（T-023）

- 时间：2026-09-15，分支 `csc/2026-09-14`，机器：macOS（arm64）
- 做法：只跑只读探测命令（版本号、路径、文件是否存在）。**没有**执行 `cap sync`、原生构建、签名、安装到设备或任何发布动作。
- Android 部分的实跑细节见 T-012 与 `docs/ANDROID_BUILD_ENV.md` §7，这里只汇总。

## 1. 共同前置：Web 产物

| 条件 | 工程要求 | 本机 | 结论 |
|---|---|---|---|
| Node | Capacitor CLI 8.x 要求 ≥ 22（CI 的 iOS job 因此单独用 Node 22） | v24.19.0 | ✅ |
| Web 构建 | `npm run build`（先过 `scripts/check-voice-config.mjs`：生产构建不许 `VITE_VOICE_TRANSPORT=mock`）→ `dist/` | T-021 实跑构建成功；资源引用检查 42 处全部存在 | ✅ |
| 原生工程同步 | `npx cap sync android|ios`：生成 `android/capacitor-cordova-android-plugins/`、`android/app/src/main/assets/public/`、`ios/App/App/public/` 等（均被 .gitignore 覆盖） | 本次未执行 | —— |

## 2. iOS

| 条件 | 工程要求 | 本机（探测命令 → 结果） | 结论 |
|---|---|---|---|
| Xcode | 完整 Xcode（`xcodebuild`、`xcrun simctl`） | `xcode-select -p` → `/Library/Developer/CommandLineTools`；`xcodebuild -version` → `requires Xcode, but active developer directory ... is a command line tools instance` | ❌ **iOS 构建与模拟器在本机都跑不了** |
| 依赖管理 | **Swift Package Manager**：`ios/App/CapApp-SPM/Package.swift`（Capacitor CLI 生成，不手改），`capacitor-swift-pm` 精确锁 `8.3.1`；插件包按相对路径引用 `../../../node_modules/@capacitor/*` | 没有 `Podfile`；`pod` 未安装 —— **本工程不需要 CocoaPods** | ✅（但首次解析 SPM 需要联网拉 `capacitor-swift-pm`，且必须先有 `node_modules`） |
| 最低系统 | `IPHONEOS_DEPLOYMENT_TARGET = 15.0`，`platforms: [.iOS(.v15)]` | —— | —— |
| 签名 | `CODE_SIGN_STYLE = Automatic`，工程里**没有** `DEVELOPMENT_TEAM` | —— | 真机 / 归档需要在 Xcode 里选 Team；CI 用 `CODE_SIGNING_ALLOWED=NO` 只构建模拟器 |
| 推送 | Xcode 里手动加 Push Notifications capability；后端 APNs key（README「推送通知设置」） | —— | 需要 Apple Developer 账号，本机无法验证 |
| 版本对齐 | —— | 已安装：`@capacitor/core 8.5.1`、`@capacitor/android 8.5.1`，但 `@capacitor/cli 8.3.1`、`@capacitor/ios 8.3.1`、SPM 锁 `8.3.1` | ⚠ core 与 iOS 原生层差一个小版本。统一版本属于依赖变更，本次未做 |

## 3. Android（汇总自 T-012）

| 条件 | 工程要求 | 本机 | 结论 |
|---|---|---|---|
| JDK | 文档推荐 Temurin 21 | 只有 Temurin 25.0.4 | ⚠ Gradle 8.14.3 能跑到配置阶段，完整编译未验证 |
| Android SDK | `compileSdk 36` / `targetSdk 36` / `minSdk 24`，build-tools 36 | `ANDROID_HOME`、`ANDROID_SDK_ROOT` 为空；无 `adb` / `sdkmanager` / `emulator` | ❌ **native build 与 APK 在本机跑不了** |
| Gradle wrapper | 入库版本 8.14.3（AGP 8.13.0 要求 ≥ 8.13） | 工作区被改成 8.9（用户未提交改动），实跑报 `Minimum supported Gradle version is 8.13` | ⚠ 见 BLOCKED.md |
| `gradlew` | —— | git mode `100644` 且 `core.autocrlf=true` 使其成为 CRLF：`./gradlew` permission denied，`sh gradlew` 语法错误 | ⚠ 等价命令见 `docs/ANDROID_BUILD_ENV.md` §7.2 |
| 发布签名 | `android/app/build.gradle` 里**没有** `signingConfigs` | —— | 只能出 debug 包；release 签名需要 keystore（凭据，属 RED，未涉及） |
| 设备 | —— | 无真机、无模拟器 | ❌ |

## 4. 结论

- 本机能做：Web 构建、产物检查、前后端测试、Android Gradle 的配置阶段核对。
- 本机不能做：iOS 任何原生构建（缺完整 Xcode）、Android native build（缺 SDK）、任何真机验证、任何签名或发布。
  这些在本机一律记 **NOT_RUN**。
- 让本机具备移动端构建能力需要安装 Xcode、Android SDK（及 JDK 21），属于装依赖 / 装工具，需要 Enos 决定。

## 5. 顺带修正的说明

`README.md`「推送通知设置 (iOS)」写着「`npx cap sync ios` 会自动安装 `@capacitor/push-notifications` 的 Pod」。
本工程用的是 SPM，没有 Podfile —— 已改成与 `Package.swift` 一致的说法，并在「iOS 部署」一节注明需要完整 Xcode。
