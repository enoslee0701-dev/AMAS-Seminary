# AMAS Seminary — 开发者文档

> **用途**：本文档记录 AMAS Seminary 项目的完整架构、技术栈、功能模块和部署方式，供开发者从零复刻或接手维护使用。

---

## 目录

1. [项目概述](#1-项目概述)
2. [技术栈总览](#2-技术栈总览)
3. [项目目录结构](#3-项目目录结构)
4. [本地开发环境](#4-本地开发环境)
5. [前端架构](#5-前端架构)
   - 5.1 [App Shell 与导航](#51-app-shell-与导航)
   - 5.2 [Context / 状态管理](#52-context--状态管理)
   - 5.3 [Service 层（双网关架构）](#53-service-层双网关架构)
   - 5.4 [五大功能模块](#54-五大功能模块)
   - 5.5 [设计系统（CSS Token）](#55-设计系统css-token)
6. [后端架构](#6-后端架构)
   - 6.1 [服务器入口](#61-服务器入口)
   - 6.2 [API 路由一览](#62-api-路由一览)
   - 6.3 [数据库 Schema](#63-数据库-schema)
   - 6.4 [鉴权系统](#64-鉴权系统)
   - 6.5 [LiveKit 语音集成](#65-livekit-语音集成)
7. [环境变量](#7-环境变量)
8. [关键数据模型](#8-关键数据模型)
9. [iOS 原生壳（iOS Shell）](#9-ios-原生壳ios-shell)
10. [部署](#10-部署)
    - 10.1 [后端 — Fly.io](#101-后端--flyio)
    - 10.2 [前端 — GitHub Pages](#102-前端--github-pages)
11. [功能完成度](#11-功能完成度)
12. [从零复刻指南](#12-从零复刻指南)

---

## 1. 项目概述

**AMAS Seminary**（亚洲宣教神学院）是一个面向神学生、教授和教职人员的移动端 Web 应用，以 iOS 原生壳（WKWebView）封装运行在 iPhone 上。

### 核心功能

| 模块 | 说明 |
|------|------|
| 🏠 首页 (Home) | 院训、公告、异象、快捷入口 |
| 📚 课程 (Courses) | 学士/硕士/博士三级课程体系，含视频、讲义、进度追踪 |
| 👥 社区 (Community) | 校友动态（跨用户帖子+评论+点赞）、语音教室、代祷事项、聊天 |
| 📖 图书馆 (Library) | 电子图书馆，支持 PDF 阅读、收藏、进度记录 |
| 👤 个人中心 (Profile) | 用户资料、学习数据统计、成绩单、设置 |

### 运行形态

- **iOS App**：通过 Xcode 打包，WKWebView 加载本地 Vite Dev Server（开发）或静态构建产物（生产）
- **Web 版**：可直接在浏览器访问（用于开发调试）
- **离线模式**：无服务器时，数据存储于 `localStorage`（Local Gateway）
- **在线模式**：连接后端 API，数据跨设备同步（HTTP Gateway）

---

## 2. 技术栈总览

### 前端

| 技术 | 版本 | 用途 |
|------|------|------|
| React | 19.x | UI 框架 |
| TypeScript | 5.x | 类型安全 |
| Vite | 6.x | 构建工具，Dev Server 端口 `4174` |
| pdfjs-dist | 5.x | 浏览器内 PDF 渲染 |
| livekit-client | 2.x | LiveKit WebRTC 客户端 |
| Vitest | 2.x | 单元测试 |
| Prettier + ESLint | — | 代码规范 |

**无** Tailwind、无 UI 组件库（Radix/shadcn/MUI），全部用原生 CSS + inline SVG 图标。

### 后端

| 技术 | 版本 | 用途 |
|------|------|------|
| Node.js | 22 | 运行时 |
| Hono | 4.x | HTTP 框架（类 Express，支持 Edge） |
| better-sqlite3 | 12.x | 同步 SQLite 数据库驱动 |
| bcryptjs | 3.x | 密码哈希 |
| livekit-server-sdk | 2.x | LiveKit 服务端 Token 签发 |
| zod | 4.x | 请求数据校验 |

### 基础设施

| 服务 | 用途 |
|------|------|
| Fly.io | 后端容器部署（免费额度：shared-cpu-1x, 256MB RAM） |
| GitHub Pages | 前端静态托管 |
| LiveKit Cloud | 语音教室 WebRTC 服务 |
| Docker | 后端容器化（多阶段构建） |

---

## 3. 项目目录结构

```
AMAS-Seminary/
├── src/                          # React 前端源码
│   ├── App.tsx                   # 根组件：标签导航 + 视图路由
│   ├── main.tsx                  # React 入口
│   ├── styles.css                # 全局样式（~6000 行，无 Tailwind）
│   ├── vite-env.d.ts
│   │
│   ├── components/layout/
│   │   └── BottomNav.tsx         # 底部标签栏（5 个 Tab + 角标）
│   │
│   ├── context/                  # React Context 状态管理层
│   │   ├── AppProviders.tsx      # 合并所有 Provider
│   │   ├── AuthProvider.tsx      # 鉴权状态、Session 管理
│   │   ├── DomainProvider.tsx    # 应用域数据快照
│   │   ├── NavigationProvider.tsx# Tab 路由、深链路由
│   │   ├── SyncProvider.tsx      # 服务器同步状态
│   │   └── appOrchestrator.ts   # 启动序列、同步编排
│   │
│   ├── data/
│   │   ├── mockData.ts           # 课程、图书馆、社区静态数据
│   │   └── content/index.ts     # 首页内容（公告、异象等）
│   │
│   ├── services/                 # API 服务层
│   │   ├── appContracts.ts       # 所有服务接口定义（TypeScript interfaces）
│   │   ├── appGateway.ts         # 网关工厂（根据环境变量切换 local/remote）
│   │   ├── httpAppGateway.ts     # HTTP 网关（连接真实后端）
│   │   ├── localAppGateway.ts    # Local 网关（localStorage 离线存储）
│   │   ├── appRepository.ts     # 快照持久化 + 旧版数据迁移
│   │   ├── appBackup.ts          # 快照导出/备份
│   │   └── appSyncBootstrap.ts  # 初始化同步 + 恢复逻辑
│   │
│   ├── hooks/
│   │   └── usePersistentState.ts # localStorage 持久化 useState Hook
│   │
│   ├── types/
│   │   └── app.ts                # 全部 TypeScript 类型定义
│   │
│   └── features/                 # 功能模块（按 Tab 划分）
│       ├── auth/
│       │   └── AuthGateway.tsx   # 登录/注册/教授申请 UI
│       ├── home/
│       │   └── HomeView.tsx      # 首页视图
│       ├── courses/
│       │   ├── CoursesView.tsx   # 课程选择页 + 课程列表
│       │   ├── CourseDetailView.tsx # 课程详情（大纲/材料/视频）
│       │   ├── LessonVideoPlayer.tsx # 视频播放器
│       │   ├── courseState.ts    # 课程进度计算
│       │   └── videoEmbed.ts    # 视频 URL 解析（YouTube/Vimeo）
│       ├── community/
│       │   ├── CommunityView.tsx # 社区主视图（动态/语音/代祷/聊天）
│       │   ├── ChatView.tsx      # 私信/聊天会话
│       │   ├── PrayerBoard.tsx   # 代祷事项看板
│       │   ├── VoiceRoomsPanel.tsx # 语音教室列表 + 管理
│       │   ├── communityState.ts # 社区数据处理
│       │   ├── communityVisuals.tsx # 社区 UI 组件（Avatar、标签等）
│       │   ├── useLiveKitRoom.ts # LiveKit 房间连接 Hook
│       │   └── relativeTime.ts  # 相对时间格式化
│       ├── library/
│       │   ├── LibraryView.tsx   # 图书馆主视图
│       │   ├── LibraryResourceSheet.tsx # 资源详情底部抽屉
│       │   ├── PdfReader.tsx     # 内嵌 PDF 阅读器
│       │   ├── libraryState.ts   # 图书馆数据处理
│       │   └── readerUrl.ts     # PDF Reader URL 解析
│       ├── profile/
│       │   ├── ProfileView.tsx   # 个人中心页
│       │   ├── ProfileSettingsSheet.tsx # 设置抽屉（改密码/删账号）
│       │   └── profileState.ts  # 个人资料辅助函数
│       └── search/
│           ├── GlobalSearch.tsx  # 全局搜索浮层（Cmd+K 触发）
│           └── searchIndex.ts   # 搜索索引构建与查询
│
├── server/                       # Node.js 后端
│   ├── index.mjs                 # 服务器入口（端口、数据库初始化）
│   ├── app.mjs                   # Hono 应用组装（CORS、路由注册）
│   ├── db.mjs                    # SQLite 初始化 + 迁移执行
│   ├── schemas.mjs               # Zod 请求校验 Schema
│   ├── amas-api.mjs              # API 路由聚合
│   ├── data/
│   │   └── amas.db               # SQLite 数据库文件
│   ├── lib/
│   │   ├── auth.mjs              # Session Token 生成/校验
│   │   ├── seedPosts.mjs         # 初始帖子数据播种
│   │   └── snapshot.mjs         # 快照读写辅助
│   ├── migrations/
│   │   ├── 0001_initial.sql      # 用户表、Session、快照
│   │   ├── 0002_prayer.sql       # 代祷事项 + 代祷人
│   │   ├── 0003_voice_state.sql  # 语音教室状态（主持/发言）
│   │   └── 0004_posts.sql        # 跨用户帖子 + 评论 + 点赞
│   ├── routes/
│   │   ├── auth.mjs              # 注册/登录/修改密码/删账号
│   │   ├── profile.mjs           # 个人资料读/写
│   │   ├── learning.mjs          # 课程学习进度同步
│   │   ├── library.mjs           # 图书馆阅读进度同步
│   │   ├── sync.mjs              # 完整快照读/写
│   │   ├── prayer.mjs            # 代祷事项 CRUD + 代祷操作
│   │   ├── posts.mjs             # 社区帖子 + 评论 + 点赞
│   │   └── voice.mjs             # 语音房间状态 + LiveKit Token
│   └── tests/                    # 服务端测试（Node 原生 test runner）
│
├── ios-shell/                    # iOS 原生壳（Objective-C）
│   ├── WebViewController.m/h     # WKWebView 主控制器
│   ├── AppDelegate.m/h           # iOS App 生命周期
│   ├── SceneDelegate.m/h         # UIScene 管理
│   ├── main.m                    # iOS 入口
│   └── Info.plist               # App 配置（Bundle ID: org.amas.seminary）
│
├── scripts/                      # 实用脚本
│   ├── restart-ios-sim.sh        # 重启 iOS 模拟器中的 App
│   ├── build-ios-shell.sh        # 编译 iOS 壳到模拟器
│   ├── sync-from-simulator.sh   # 从模拟器同步数据
│   └── smoke-remote*.mjs        # API 集成冒烟测试
│
├── .claude/
│   └── settings.local.json       # Claude Code 钩子（文件变更后自动重启模拟器）
│
├── .env.example                  # 环境变量示例
├── vite.config.ts                # Vite 配置（端口 4174）
├── tsconfig.json                 # TypeScript 配置
├── fly.toml                      # Fly.io 部署配置
├── Dockerfile                   # 多阶段 Docker 构建
└── package.json                  # 项目依赖和脚本
```

---

## 4. 本地开发环境

### 前置要求

- Node.js 22+
- npm 10+
- Xcode 16+（仅 iOS 模拟器需要）
- iOS 模拟器设备：iPhone 17 Pro，UDID `ADC7BD92-1092-45A9-992E-2D6EF85D1265`（可按需调整）

### 安装依赖

```bash
git clone <repo-url> AMAS-Seminary
cd AMAS-Seminary
npm install
```

### 启动方式

**方式 A：纯前端（Local Gateway，数据存 localStorage，无需后端）**

```bash
npm run dev
# Vite Dev Server: http://127.0.0.1:4174
```

**方式 B：前端 + 后端（HTTP Gateway，数据同步到 SQLite）**

```bash
# 终端 1：启动后端 API
npm run api           # 监听 http://127.0.0.1:8787

# 终端 2：启动前端（切换到 remote 模式）
npm run dev:remote    # 等价于 VITE_APP_GATEWAY_MODE=remote VITE_API_BASE_URL=http://127.0.0.1:8787 vite
```

**方式 C：iOS 模拟器**

1. 构建 iOS 壳到模拟器：
```bash
./scripts/build-ios-shell.sh
```
2. 启动前端（模拟器访问 `http://127.0.0.1:4174`）：
```bash
npm run dev
```
3. 启动 App：
```bash
xcrun simctl launch ADC7BD92-1092-45A9-992E-2D6EF85D1265 org.amas.seminary
```

### 运行测试

```bash
npm test              # 全量运行
npm run test:watch    # 监听模式
```

---

## 5. 前端架构

### 5.1 App Shell 与导航

**`src/App.tsx`** 是根组件，负责：

- 渲染 `<AppProviders>` 包裹整个应用
- 未登录时渲染 `<AuthGateway>`
- 已登录时渲染五个 Tab 对应的视图
- 渲染 `<BottomNav>` 底部导航
- 渲染 `<GlobalSearch>` 全局搜索浮层

**`src/components/layout/BottomNav.tsx`** 底部导航栏：

- 五个 Tab：Home（首页）、Courses（课程）、Community（社区）、Library（图书馆）、Profile（我的）
- 激活状态用 `data-active="true"` 属性控制样式
- 支持角标（社区未读数等）

### 5.2 Context / 状态管理

应用使用 React Context 管理全局状态，分为四个独立 Provider：

```
AppProviders
├── AuthProvider        — 用户登录状态、Session、账号信息
├── DomainProvider      — 应用域数据（课程进度、帖子、语音房等）
├── NavigationProvider  — 当前 Tab、子路由、深链跳转
└── SyncProvider        — 服务器连接状态、同步历史
```

**`appOrchestrator.ts`** 编排启动流程：

1. 从 `localStorage` 读取本地快照
2. 尝试连接后端（Probe 请求）
3. 若连接成功，拉取服务器最新快照并合并
4. 若连接失败，继续使用本地快照
5. 定期触发 Session 刷新

### 5.3 Service 层（双网关架构）

```
appGateway.ts（工厂）
    │
    ├── VITE_APP_GATEWAY_MODE=local  → localAppGateway.ts（localStorage）
    └── VITE_APP_GATEWAY_MODE=remote → httpAppGateway.ts（HTTP API）
```

所有服务均实现 `appContracts.ts` 中定义的接口：

| 接口 | 方法 |
|------|------|
| `AuthServiceContract` | readSession / login / register / logout / changePassword / deleteAccount |
| `ProfileServiceContract` | read / update |
| `LearningRuntimeServiceContract` | readCourseRuntime / updateCourseRuntime |
| `LibraryRuntimeServiceContract` | readLibraryRuntime / updateLibraryRuntime |
| `AppSyncServiceContract` | readSnapshot / writeSnapshot |
| `PrayerServiceContract` | list / create / intercede / unintercede / setAnswered / delete |
| `PostsServiceContract` | list / create / delete / toggleLike / addComment / deleteComment |
| `VoiceServiceContract` | getState / requestSpeaker / cancelSpeakerRequest / promote / demote / declineRequest |

**本地快照结构**（存于 `localStorage` key `amas_snapshot_v1`）：

```ts
AppDomainSnapshot {
  version: 1
  authSession: AuthSession | null
  profile: ProfileState
  courseRuntime: CourseRuntimeRecord      // 每门课的进度
  libraryRuntime: LibraryRuntimeRecord    // 每个资源的阅读状态
  posts: CommunityPostPreview[]           // 社区帖子（本地模式时）
  conversations: ConversationPreview[]    // 聊天会话
  notifications: CommunityNotification[]
  chatMessages: ChatMessageRecord
  voiceRooms: VoiceRoom[]
}
```

### 5.4 五大功能模块

#### 🏠 Home（首页）

`src/features/home/HomeView.tsx`

- 顶部英雄区（院名 + 宣教图片）
- 院务公告轮播卡片
- 三大异象卡片（学术卓越 / 灵性培育 / 工场导向）
- 快捷入口（学院概览等）
- 内容数据来自 `src/data/content/index.ts`（纯静态）

#### 📚 Courses（课程）

`src/features/courses/`

**流程：**
1. `CoursesView` → 程序选择页（全部 / 学士 / 硕士 / 博士，2×2 渐变卡片）
2. → 课程列表（按学位过滤）
3. → `CourseDetailView`（课程详情：大纲 / 材料 / 视频）
4. → `LessonVideoPlayer`（课时视频，支持 YouTube/Vimeo 嵌入）

**进度追踪：** `courseState.ts` 计算 `completedLessonsCount`、`progressValue`（0-100%）

**数据来源：** `src/data/mockData.ts` 中的静态课程数据（约 20+ 门课）

#### 👥 Community（社区）

`src/features/community/`

四个子标签：
- **校友动态**：帖子列表，支持点赞、评论，真实跨用户数据（后端 `posts` 表）
- **语音教室**：`VoiceRoomsPanel.tsx`，LiveKit WebRTC，房间状态由后端管理
- **代祷事项**：`PrayerBoard.tsx`，公开祷告需求，支持为他人代祷（后端 `prayer_requests` 表）
- **联系人/消息**：`ChatView.tsx`，私信对话（当前为本地状态）

**LiveKit 集成：**
- `useLiveKitRoom.ts`：封装 `livekit-client` SDK
- 后端 `/voice/:roomId/token` 接口签发 AccessToken
- 首位加入者自动成为主持人（`canPublish=true`），其余人为听众
- 主持人可升降发言权

#### 📖 Library（图书馆）

`src/features/library/`

- 资源列表（电子书 / 期刊 / 有声书 / 档案）
- 按分类过滤（精选 / 研究 / 音频 / 院史）
- `LibraryResourceSheet`：底部抽屉展示资源详情
- `PdfReader`：基于 `pdfjs-dist` 的内嵌 PDF 阅读器
- 收藏和阅读进度记录到 `libraryRuntime`

**数据来源：** `src/data/mockData.ts` 中的静态图书馆资源数据

#### 👤 Profile（个人中心）

`src/features/profile/`

- 240px 深色英雄横幅 + 用户头像（字母头像）+ 姓名/学位
- 三格统计卡（已修课程 / 学习时长 / 进行中课程），与横幅 40px 重叠
- 学习动态周图（SVG 条形图，基于真实学习记录）
- 最近学习记录
- 成绩单入口（GPA 3.8 徽章）
- 支付管理、电子名片（占位功能）
- 退出登录（玫瑰红按钮）
- `ProfileSettingsSheet`：修改昵称/邮箱/生平、改密码、删除账号

### 5.5 设计系统（CSS Token）

所有样式写在 `src/styles.css`，无外部 CSS 框架。

**主色彩 Token（在 `:root` 定义）：**

```css
--color-primary: #1d4ed8;          /* 品牌蓝 */
--color-primary-strong: #1e3a8a;   /* 深品牌蓝 */
--color-accent: #10b981;           /* 祖母绿强调色 */
--color-bg: #f7f9fc;               /* 页面背景 */
--color-surface: #ffffff;          /* 卡片背景 */
--color-text-strong: #0f172a;      /* 主文字 */
--color-text-secondary: #475569;   /* 次文字 */
--color-text-muted: #94a3b8;       /* 辅助文字 */
--color-border-soft: #f1f5f9;      /* 浅边框 */
```

**圆角 Token：**

```css
--radius-sm: 6px;
--radius-md: 10px;
--radius-xl: 16px;
--radius-2xl: 20px;
```

**间距 Token：**

```css
--space-1: 4px;   --space-2: 8px;
--space-3: 12px;  --space-4: 16px;
--space-5: 20px;  --space-6: 24px;
```

**CSS Class 命名规范：**

```
{feature}-v2-{element}[--{modifier}]
```

例如：
- `.courses-v2-program-card--bachelor`
- `.library-v2-resource-badge--ebook`
- `.profile-v2-stat-icon--book`
- `.community-v2-subtab--active`

**iOS 安全区适配：**

```css
--amas-safe-top: env(safe-area-inset-top, 44px);
--amas-safe-bottom: env(safe-area-inset-bottom, 34px);
```

**深色模式：** `@media (prefers-color-scheme: dark)` 覆盖颜色变量

---

## 6. 后端架构

### 6.1 服务器入口

`server/index.mjs` 启动流程：

1. 读取环境变量（PORT、HOST、DATA_DIR）
2. 执行数据库迁移（`db.mjs` → 顺序执行 `migrations/*.sql`）
3. 初始化 Hono 应用并注册所有路由
4. 绑定到 `HOST:PORT`

```
GET /health   → 200 {"status":"ok"}（Fly.io 健康检查）
```

### 6.2 API 路由一览

所有路由以 `/api` 为前缀，除 `/health`。

**认证（`/api/auth`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/auth/register` | 注册（account + password + degree + displayName） |
| POST | `/api/auth/login` | 登录，返回 SessionToken |
| POST | `/api/auth/logout` | 退出，销毁 Session |
| GET | `/api/auth/session` | 读取当前 Session |
| POST | `/api/auth/session/refresh` | 刷新 Session TTL |
| POST | `/api/auth/password` | 修改密码 |
| DELETE | `/api/auth/account` | 删除账号（需传 confirmText） |
| POST | `/api/auth/professor-application` | 提交教授入驻申请 |

**个人资料（`/api/profile`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/profile` | 读取个人资料 |
| PUT | `/api/profile` | 更新个人资料 |

**学习进度（`/api/learning`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/learning/runtime` | 读取课程学习进度 |
| PUT | `/api/learning/runtime` | 更新课程学习进度 |

**图书馆（`/api/library`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/library/runtime` | 读取图书馆阅读状态 |
| PUT | `/api/library/runtime` | 更新阅读状态 |

**快照同步（`/api/sync`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/sync/snapshot` | 读取完整 AppDomainSnapshot |
| PUT | `/api/sync/snapshot` | 覆盖写入完整 AppDomainSnapshot |

**代祷事项（`/api/prayer`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/prayer` | 列表（?status=open\|answered\|all） |
| POST | `/api/prayer` | 新建祷告需求 |
| POST | `/api/prayer/:id/intercede` | 为此需求代祷 |
| DELETE | `/api/prayer/:id/intercede` | 取消代祷 |
| PUT | `/api/prayer/:id/answered` | 标记为已蒙应允 |
| DELETE | `/api/prayer/:id` | 删除（仅作者） |

**社区帖子（`/api/posts`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/posts` | 帖子列表（带点赞/评论数） |
| POST | `/api/posts` | 发布帖子 |
| DELETE | `/api/posts/:id` | 删帖（仅作者） |
| POST | `/api/posts/:id/like` | 点赞 / 取消点赞 |
| POST | `/api/posts/:id/comments` | 评论 |
| DELETE | `/api/posts/:id/comments/:commentId` | 删评论 |

**语音教室（`/api/voice`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/voice/:roomId/state` | 读取房间状态（主持人/发言者/申请队列） |
| POST | `/api/voice/:roomId/join` | 加入房间（首位成为主持人） |
| POST | `/api/voice/:roomId/request-speaker` | 申请发言权 |
| DELETE | `/api/voice/:roomId/request-speaker` | 取消申请 |
| POST | `/api/voice/:roomId/promote/:account` | 主持人升为发言者 |
| DELETE | `/api/voice/:roomId/speakers/:account` | 主持人降为听众 |
| DELETE | `/api/voice/:roomId/requests/:account` | 主持人拒绝申请 |
| GET | `/api/voice/:roomId/token` | 获取 LiveKit AccessToken |

### 6.3 数据库 Schema

数据库文件：`server/data/amas.db`（SQLite），通过四次迁移建立。

**Migration 0001 — 用户、Session、快照**

```sql
users (
  account TEXT PRIMARY KEY,    -- 用户名或邮箱
  passwordHash TEXT NOT NULL,  -- bcryptjs 哈希
  displayName TEXT NOT NULL,
  role TEXT DEFAULT 'student', -- 'student' | 'professor' | 'admin'
  degree TEXT NOT NULL,        -- 'B.Th' | 'M.Div' | 'M.P.Th' | 'D.Min'
  createdAt TEXT NOT NULL
)

sessions (
  token TEXT PRIMARY KEY,      -- 随机 UUID
  account TEXT NOT NULL,       -- 外键 users.account
  lastAuthenticatedAt TEXT NOT NULL,
  expiresAt TEXT               -- NULL = 永不过期
)

professor_applications (
  id TEXT PRIMARY KEY,
  name, email, institution, focus TEXT,
  submittedAt TEXT NOT NULL,
  status TEXT DEFAULT 'submitted',
  payloadJson TEXT NOT NULL
)

snapshots (
  account TEXT PRIMARY KEY,    -- 每用户一行
  snapshotJson TEXT NOT NULL,  -- 完整 AppDomainSnapshot JSON
  updatedAt TEXT NOT NULL
)
```

**Migration 0002 — 代祷事项**

```sql
prayer_requests (
  id TEXT PRIMARY KEY,
  authorAccount TEXT NOT NULL,
  authorName TEXT NOT NULL,
  authorAnonymous INTEGER DEFAULT 0,
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT DEFAULT 'open',  -- 'open' | 'answered'
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
)

prayer_intercessions (
  requestId TEXT NOT NULL,
  account TEXT NOT NULL,
  prayedAt TEXT NOT NULL,
  PRIMARY KEY (requestId, account)  -- 防止重复代祷
)
```

**Migration 0003 — 语音教室状态**

```sql
voice_room_state (
  roomId TEXT PRIMARY KEY,
  hostAccount TEXT NOT NULL,   -- 当前主持人
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
)

voice_room_speakers (
  roomId TEXT NOT NULL,
  account TEXT NOT NULL,
  promotedBy TEXT NOT NULL,
  promotedAt TEXT NOT NULL,
  PRIMARY KEY (roomId, account)
)

voice_room_speaker_requests (
  roomId TEXT NOT NULL,
  account TEXT NOT NULL,
  requestedAt TEXT NOT NULL,
  PRIMARY KEY (roomId, account)  -- 防止重复申请
)
```

**Migration 0004 — 跨用户帖子**

```sql
community_posts (
  id TEXT PRIMARY KEY,
  authorAccount TEXT NOT NULL,
  authorName TEXT NOT NULL,   -- 发帖时冻结，不随用户改名变化
  authorRole TEXT NOT NULL,
  badge TEXT NOT NULL,
  content TEXT NOT NULL,
  courseId TEXT,              -- 关联课程（可为 NULL）
  voiceRoomId TEXT,           -- 关联语音室（可为 NULL）
  voiceRoomTitle TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
)

community_post_likes (
  postId TEXT NOT NULL,
  account TEXT NOT NULL,
  likedAt TEXT NOT NULL,
  PRIMARY KEY (postId, account)  -- 防止重复点赞
)

community_post_comments (
  id TEXT PRIMARY KEY,
  postId TEXT NOT NULL,
  authorAccount TEXT NOT NULL,
  authorName TEXT NOT NULL,
  content TEXT NOT NULL,
  createdAt TEXT NOT NULL
)
```

### 6.4 鉴权系统

- 注册：密码用 `bcryptjs.hash(password, 10)` 存储
- 登录：`bcryptjs.compare()` 校验，成功则生成 `crypto.randomUUID()` 作为 Token
- Session：Token 存于 `sessions` 表，TTL 默认 12 小时（可配置）
- 请求鉴权：从 `Authorization: Bearer <token>` 或 `x-amas-session` Header 读取
- 已登录用户才能访问 `/api/prayer`、`/api/posts`、`/api/voice`

### 6.5 LiveKit 语音集成

**后端（Token 签发）：**

```js
// server/routes/voice.mjs
import { AccessToken } from 'livekit-server-sdk';

const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
  identity: account,
  name: displayName,
});
at.addGrant({
  roomJoin: true,
  room: roomId,
  canPublish: isHostOrSpeaker,  // 主持人/发言者 = true，听众 = false
  canSubscribe: true,
});
const token = await at.toJwt();
```

**前端（房间连接）：**

```ts
// src/features/community/useLiveKitRoom.ts
import { Room, RoomEvent } from 'livekit-client';

const room = new Room();
await room.connect(LIVEKIT_URL, token);
room.on(RoomEvent.ParticipantConnected, ...);
room.on(RoomEvent.ParticipantDisconnected, ...);
```

**LiveKit 环境变量（后端）：**
```
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=APIxxxxxxxxx
LIVEKIT_API_SECRET=your_secret
```

---

## 7. 环境变量

### 前端（`.env` 或启动命令前缀）

| 变量名 | 说明 | 默认值 |
|--------|------|--------|
| `VITE_APP_GATEWAY_MODE` | `local`（localStorage）或 `remote`（API） | `local` |
| `VITE_API_BASE_URL` | 后端 API 地址（`remote` 模式必填） | — |

### 后端（系统环境变量或 Fly.io Secrets）

| 变量名 | 说明 | 默认值 |
|--------|------|--------|
| `AMAS_API_PORT` | 监听端口 | `8787` |
| `AMAS_API_HOST` | 监听地址 | `127.0.0.1` |
| `AMAS_API_SESSION_TTL_MS` | Session 有效期（毫秒） | `43200000`（12h） |
| `AMAS_API_ALLOWED_ORIGINS` | CORS 允许来源（逗号分隔） | `http://127.0.0.1:4174,...` |
| `AMAS_API_DATA_DIR` | SQLite 文件目录 | `server/data` |
| `LIVEKIT_URL` | LiveKit 云地址 | — |
| `LIVEKIT_API_KEY` | LiveKit API Key | — |
| `LIVEKIT_API_SECRET` | LiveKit API Secret | — |

---

## 8. 关键数据模型

```ts
// 用户学习进度（每门课一行）
type CourseRuntimeState = {
  completedLessonIds: string[];   // 已完成课时 ID 数组
  lastStudiedAt: string | null;   // ISO 时间戳
  notes: string;                  // 用户笔记
}
type CourseRuntimeRecord = Record<string, CourseRuntimeState>;

// 图书馆阅读状态
type LibraryRuntimeState = {
  viewed: boolean;
  favorite: boolean;
  downloadedAt: string | null;
  currentPage: number;
}
type LibraryRuntimeRecord = Record<string, LibraryRuntimeState>;

// 用户 Profile
type ProfileState = {
  name: string;
  email: string;
  role: string;    // "神学学士 B.Th 学员" 等
  bio: string;
  location: string;
  avatarUrl: string | null;
}

// Auth Session
type AuthSession = {
  account: string;
  token: string;
  displayName: string;
  role: string;
  degree: string;
  expiresAt: string | null;
}

// 语音教室
type VoiceRoom = {
  id: string;
  title: string;
  topic: VoiceRoomTopic;         // '课程复盘' | '代祷陪伴' | '导师答疑' | '同工交通'
  hostName: string;
  listenerCount: number;
  isLive: boolean;
  members: VoiceRoomMember[];
}

// 社区帖子
type CommunityPostPreview = {
  id: string;
  authorAccount: string;
  authorName: string;
  authorRole: string;
  badge: string;
  content: string;
  courseId?: string;
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
  comments: CommunityComment[];
  createdAt: string;
}
```

---

## 9. iOS 原生壳（iOS Shell）

目录：`ios-shell/`，Bundle ID：`org.amas.seminary`

**关键文件：**

- `WebViewController.m`：核心控制器
  - 加载 `WKWebView`，默认 URL：`http://127.0.0.1:4174`（开发）
  - 若本地 Dev Server 未响应，自动尝试从打包资源加载
  - 注入 Avatar 字母头像 Polyfill Script（JavaScript 字符串注入）
  - 注入 Safe Area CSS 变量（`--amas-safe-top`、`--amas-safe-bottom`）
  - 状态栏颜色：`#1e3a8a`（AMAS 品牌蓝）
  - `WKWebViewConfiguration` 启用 `allowsInlineMediaPlayback`

- `AppDelegate.m`：标准 iOS 应用入口
- `SceneDelegate.m`：UIScene 管理，设置 `rootViewController = WebViewController`

**编译到模拟器：**

```bash
./scripts/build-ios-shell.sh
# 内部执行：
# xcodebuild -project ios-shell/AMASApp.xcodeproj \
#   -scheme AMASApp \
#   -destination 'platform=iOS Simulator,id=ADC7BD92-1092-45A9-992E-2D6EF85D1265' \
#   build install
```

**Claude Code 自动重启钩子（`.claude/settings.local.json`）：**

当 `src/` 下文件被修改保存后，自动重启模拟器中的 App：

```json
{
  "hooks": {
    "PostToolUse": [{
      "matcher": "Write|Edit",
      "hooks": [{
        "type": "command",
        "command": "jq -r '.tool_input.file_path // .tool_response.filePath // empty' | grep -q 'AMAS-Seminary/src/' && xcrun simctl terminate ADC7BD92-1092-45A9-992E-2D6EF85D1265 org.amas.seminary; sleep 0.5; xcrun simctl launch ADC7BD92-1092-45A9-992E-2D6EF85D1265 org.amas.seminary || true"
      }]
    }]
  }
}
```

---

## 10. 部署

### 10.1 后端 — Fly.io

**初次部署：**

```bash
# 安装 Fly CLI
brew install flyctl

# 登录
fly auth login

# 创建应用（使用 fly.toml 配置）
fly launch --copy-config --no-deploy

# 创建持久化 SQLite 数据卷（1GB，东京区域）
fly volumes create amas_data --size 1 --region nrt

# 设置 Secrets（必填项）
fly secrets set AMAS_API_ALLOWED_ORIGINS="https://your-github-pages-domain"
fly secrets set LIVEKIT_URL="wss://your-project.livekit.cloud"
fly secrets set LIVEKIT_API_KEY="APIxxxxxxxxx"
fly secrets set LIVEKIT_API_SECRET="your_secret"

# 部署
fly deploy
```

**后续更新：**

```bash
fly deploy
```

**服务规格（fly.toml）：**
- 机型：`shared-cpu-1x`，256MB RAM
- 区域：`nrt`（东京，适合亚洲用户）
- 自动休眠：`auto_stop_machines = "stop"`（无流量时休眠，请求时自动唤醒）
- 健康检查：`GET /health`，每 30 秒一次
- 数据持久化：`/data` 挂载 1GB Volume

**Docker 构建（Dockerfile）：**

多阶段构建：
1. `deps` 阶段：安装 production 依赖（含原生模块编译工具链）
2. `runner` 阶段：仅复制必要文件（`server/`、`node_modules`）

```dockerfile
FROM node:22-slim AS deps
# ... 安装 python3 make g++ 用于 better-sqlite3 编译
RUN npm ci --omit=dev

FROM node:22-slim AS runner
COPY --from=deps /app/node_modules ./node_modules
COPY server ./server
CMD ["node", "./server/index.mjs"]
```

### 10.2 前端 — GitHub Pages

**GitHub Actions 工作流（`.github/workflows/deploy-pages.yml`）：**

- 触发条件：push 到 `main` 分支
- 步骤：`npm ci` → `npm run build` → 上传到 GitHub Pages
- `vite.config.ts` 自动检测 `GITHUB_REPOSITORY` 并设置正确的 `base` 路径

**前端指向后端：**

在 GitHub Pages 部署时，需要设置 `VITE_API_BASE_URL` 为 Fly.io 后端地址：

```yaml
# .github/workflows/deploy-pages.yml
env:
  VITE_APP_GATEWAY_MODE: remote
  VITE_API_BASE_URL: https://amas-seminary-api.fly.dev
```

---

## 11. 功能完成度

| 功能 | 状态 | 说明 |
|------|------|------|
| 用户注册/登录 | ✅ 完成 | 含学位选择、教授申请流程 |
| 修改密码 | ✅ 完成 | 需验证原密码 |
| 删除账号 | ✅ 完成 | 需输入确认文字 |
| 个人资料编辑 | ✅ 完成 | 姓名/邮箱/简介/地点 |
| 课程体系（学士/硕士/博士） | ✅ 完成 | 静态数据，含视频/讲义/进度 |
| 课程学习进度追踪 | ✅ 完成 | 跨设备同步（remote 模式） |
| 社区帖子（跨用户） | ✅ 完成 | 实时发帖/点赞/评论 |
| 代祷事项（跨用户） | ✅ 完成 | 匿名/公开，支持代祷计数 |
| 语音教室 | ✅ 完成 | LiveKit WebRTC，主持人权限控制 |
| 私信聊天 | 🔶 本地 | 仅存 localStorage，未跨设备 |
| 图书馆浏览/收藏 | ✅ 完成 | 静态资源数据，阅读状态同步 |
| PDF 阅读器 | ✅ 完成 | pdfjs-dist 内嵌渲染 |
| 全局搜索（Cmd+K） | ✅ 完成 | 搜索课程/图书馆/帖子/房间 |
| iOS 原生壳 | ✅ 完成 | WKWebView，安全区适配 |
| AI 神学助教 | 🔶 占位 | 按钮已有，功能待实现 |
| 支付管理 | 🔶 占位 | 菜单已有，功能待实现 |
| 电子名片 | 🔶 占位 | 菜单已有，功能待实现 |
| 成绩单 | 🔶 占位 | 入口已有，功能待实现 |

---

## 12. 从零复刻指南

### 步骤 1：初始化项目

```bash
npm create vite@latest my-amas -- --template react-ts
cd my-amas
npm install
```

### 步骤 2：安装依赖

```bash
# 前端
npm install livekit-client pdfjs-dist

# 后端（一起放在同一个 package.json）
npm install hono @hono/node-server @hono/zod-validator \
  better-sqlite3 bcryptjs livekit-server-sdk zod

# 类型
npm install -D @types/bcryptjs
```

### 步骤 3：建立目录结构

按照第 3 节的目录树创建对应文件夹。

### 步骤 4：建立类型系统

先写 `src/types/app.ts`，定义全部实体类型（参考第 8 节）。

### 步骤 5：建立 Service 层

1. 写 `src/services/appContracts.ts`（接口定义）
2. 写 `src/services/localAppGateway.ts`（localStorage 实现）
3. 写 `src/services/httpAppGateway.ts`（HTTP fetch 实现）
4. 写 `src/services/appGateway.ts`（工厂：根据 env 切换）

### 步骤 6：建立后端

1. 写数据库迁移（参考第 6.3 节的 SQL）
2. 写 `server/db.mjs`（迁移执行器）
3. 按顺序写 8 个路由模块（参考第 6.2 节）
4. 写 `server/app.mjs`（Hono 应用 + CORS + 路由注册）
5. 写 `server/index.mjs`（入口）

### 步骤 7：建立 Context 层

1. `AuthProvider`（依赖 `appGateway.auth`）
2. `DomainProvider`（依赖 `appGateway.sync`）
3. `NavigationProvider`（纯 React state）
4. `SyncProvider`（依赖 `appGateway` 健康检查）
5. `AppProviders`（合并以上四个）

### 步骤 8：建立功能模块

按照 Tab 顺序，从最简单的开始：
1. Home（纯静态内容）
2. Auth（登录/注册表单）
3. Profile（调用 auth + profile API）
4. Library（静态数据 + 阅读状态）
5. Courses（静态数据 + 进度追踪）
6. Community（帖子 + 代祷 + 语音）

### 步骤 9：样式系统

1. 在 `styles.css` 顶部定义所有 CSS Token（颜色/间距/圆角）
2. 按功能模块分块写样式
3. 最后加 `@media (prefers-color-scheme: dark)` 深色模式

### 步骤 10：iOS 壳

1. 在 Xcode 新建 iOS App（Objective-C）
2. Bundle ID 设为 `org.amas.seminary`
3. 用 `WKWebView` 替换默认视图
4. 加载 `http://127.0.0.1:4174`
5. 注入 Safe Area CSS 变量

### 步骤 11：部署

1. 推送到 GitHub，启用 GitHub Pages
2. 配置 Fly.io 后端（参考第 10.1 节）
3. 注册 LiveKit Cloud 账号，获取 Key/Secret

---

*文档生成日期：2026-04-27*
*项目路径：`/Users/mac/AMAS-Seminary`*
