# Android 构建失败提示与 Gradle wrapper 依赖复核（T-028）

- 时间：2026-09-16，分支 `csc/2026-09-14`
- 做法：只读核对 + 用本机**已缓存**的三个 Gradle 发行版各跑一次 `help --offline --no-daemon`（不联网、不下载、不构建 APK）
- **未修改** `android/gradle/wrapper/gradle-wrapper.properties`（用户未提交改动，仍为 `gradle-8.9-bin`，mtime 2026-09-15 09:35）
- 前情：T-012（`docs/ANDROID_BUILD_ENV.md` §7）、T-023（`mobile-build-prereqs-2026-09-15.md`）

## 1. wrapper 当前状态

| 项 | 入库（HEAD） | 工作区 |
|---|---|---|
| `distributionUrl` | `gradle-8.14.3-all.zip` | `gradle-8.9-bin.zip` + 首行 `#Tue Sep 15 09:35:28 ICT 2026`（`wrapper` 任务改写的痕迹） |
| `distributionSha256Sum` | 无 | 无 |
| `validateDistributionUrl` / `networkTimeout` | `true` / `10000` | 同 |
| `gradle-wrapper.jar` | 自 `d88c3b5`（2026-09-03）未变，sha256 前缀 `7d3a4ac4de1c32b5` | 未改 |

工程侧的硬约束：`android/build.gradle` 用 AGP `8.13.0`，要求 **Gradle ≥ 8.13**。

## 2. 三个版本的实际失败提示（原文）

| 版本 | 来源 | 失败位置 | 提示原文 | 真实原因 |
|---|---|---|---|---|
| **8.9** | 工作区 wrapper | `app/build.gradle` 第 1 行，AGP 版本检查 | `Failed to apply plugin 'com.android.internal.version-check'.` / `Minimum supported Gradle version is 8.13. Current version is 8.9.` / 并建议把 distributionUrl 改成 `gradle-8.13-bin.zip` | wrapper 低于 AGP 下限。**与有没有 `cap sync` 无关，任何 Gradle 任务都会停在这里** |
| **8.14.3** | 入库版本 | `app/capacitor.build.gradle` 第 10 行 | `Could not read script '.../android/capacitor-cordova-android-plugins/cordova.variables.gradle' as it does not exist.` | 版本检查通过；缺 `npx cap sync android` 生成的目录 |
| **9.2.0** | 仅在 `~/.gradle` 缓存里 | settings 阶段 | `Configuring project ':capacitor-cordova-android-plugins' without an existing directory is not allowed.` / `Make sure the project directory exists and is writable.` | 同上：缺 `cap sync` 生成的目录。AGP 8.13.0 能否在 Gradle 9.2 上完成配置，**在 cap sync 之前无法判断** |

对提示本身的复核：

- 8.9 那条提示**准确且指向正确的修法**（升 wrapper），但它建议的是下限 `8.13-bin`，照做会得到第三个版本，
  而不是回到入库的 `8.14.3-all`。正确做法是丢弃工作区改动、回到入库版本，而不是照抄 AGP 的建议。
- 8.14.3 与 9.2.0 两条提示**都没有说出真正该做的事**（先 `npx cap sync android`），只说文件 / 目录不存在。
  这一点已写进 `docs/ANDROID_BUILD_ENV.md` §7.3。
- 三条提示都会先打出一串 `WARNING: A restricted method in java.lang.System has been called`：
  来自 JDK 25 对 native-platform 的限制，是噪音，不是失败原因。

## 3. 构建依赖清单（离线能走多远）

| 依赖 | 位置 | 本机状态 |
|---|---|---|
| Gradle 发行版 | `~/.gradle/wrapper/dists/` | 8.14.3-all、8.9-bin、9.2.0-bin 均已缓存（都创建于 2026-09-12 18:39–18:40）→ 这三个版本离线可启动 |
| AGP 与插件依赖 | `~/.gradle/caches/modules-2/` | `com.android.tools.build:gradle:8.13.0` 已缓存（共 69 个 group）→ 离线可过配置阶段；编译期依赖是否齐全未验证 |
| Capacitor 原生模块 | `capacitor.settings.gradle` → `../node_modules/@capacitor/{android/capacitor,app/android,push-notifications/android,status-bar/android}` | 4 个目录均存在；**删掉或未装 `node_modules` 时 settings 阶段即失败** |
| `capacitor-cordova-android-plugins/` 与 `app/src/main/assets/public/` | `npx cap sync android` 生成，已 gitignore | **不存在** → 8.14.3 / 9.2.0 都停在这里 |
| Android SDK（platform 36、build-tools 36） | `ANDROID_HOME` | 未安装 → 过了 cap sync 之后也会停在 SDK 定位 |
| JDK | —— | 仅 Temurin 25.0.4；三个版本都能跑到上述失败点，完整编译未验证 |

工程级缓存 `android/.gradle/` 下的版本目录：`8.14.3` 创建于 2026-09-12 18:41，`8.9` 创建于 2026-09-12 19:11，
`9.2.0` 是本次复核创建的（2026-09-16 04:41）。即 09-12 当天先用入库的 8.14.3 跑过，约半小时后改用 8.9。
改动的动机本复核无从得知。

## 4. 结论与建议（未执行）

1. 工作区的 `gradle-8.9-bin` **在当前工程上不可能构建成功**（被 AGP 版本检查挡在第一步），且没有带来任何可验证的收益。
   建议由 Enos / Luna 决定丢弃该改动、回到入库的 `8.14.3-all`（`git checkout -- android/gradle/wrapper/gradle-wrapper.properties`）。
   该操作会覆盖用户未提交改动，CSC 不执行。
2. 若要验证 Gradle 9.x，需先完成 `npm run build && npx cap sync android` 并装好 Android SDK，再单独评估，不应以改 wrapper 的方式试探。
3. 可考虑为 wrapper 加 `distributionSha256Sum`（改构建配置，需复核）。
