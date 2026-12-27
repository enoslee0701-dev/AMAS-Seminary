完成。`b9cc7a9` 在隔离分支 `worktree-db-13c-realtime`，**未推 main**。

## DISCOVER EXIT NAV SYNC — 交付报告

### 同步了什么

读 `git -C AMAS-website show c99fcf3 -- discover.html`（只读另一仓）。官网那次改动的起因是该页 `<a href>` 数为 0 —— 进得去出不来。同步项：

- **CSS**：`.site-exit` / `.back-link` 与官网副本**逐字一致**（含 44px 触控高度、`:focus-visible` outline、结果页 `padding-bottom: 84px` 让开固定底栏）。
- **markup**：放在四个屏幕 `div` **之外**，所以 `show()` 切屏时始终可见；纯静态 `<a>`，不读写 `answers` / `lastResult`。

### 唯一的差异：目的地与文案（这是关键判断，不是照抄）

```
官网副本   href="index.html"  →「返回官网」     同级 index.html = 官网首页
App 副本   href="/"           →「返回 App 首页」 同级 index.html = App 的 SPA 入口
```

依据（都是本仓既有事实，不是我定的）：无 router 库、vite 无 `base`、App UI 中没有任何链接指向 `/discover.html`、App 侧**没有配置任何官网地址**（只有展示用的 `amas.edu` 文本）。而本页自己已有 `APP_LINK = { url: "/", ... }`，注释写明「回到 App 根路径」—— 目的地取自这份既有配置。

照抄官网文案会把用户送回 App、却告诉他「回到官网」。App 特有的 `IMG_BASE = '/images/archetypes/'` 与 `"app-discover"` 交接参数均未被官网副本覆盖。

### 本地实测 `scripts/verify-discover-exit.mjs` — **25/25 PASS**

用本仓既有的 puppeteer-core（与 5 个回归脚本同一套），起一个极小静态服务器把 `public/` 挂根上，`/` 返回可识别的 `APP_SPA_ROOT_MARKER` —— 这样「真的导航到了 App 根路径」是可断言的事实，不是看 URL 猜。

| 组 | 覆盖 |
|---|---|
| 源文件 | 是真 `<a href>` 不是 `button onclick`（原生键盘可达/中键新标签页/右键复制）；★ 文案不得照抄「返回官网」；★ `href="/"` 与 `APP_LINK.url` 对齐；App 资源路径与交接参数未被覆盖；同步声明文件头仍在 |
| 四屏常驻 | landing / quiz / result / detail 全部可见；★ 用户看到的 `innerText` 是「返回 App 首页」 |
| 移动端 375px | 触控高度 ≥ 44px；无横向溢出 |
| 结果页底栏 | `padding-bottom` ≥ 84px；滚到底 `link.bottom=636 < sticky.top=663`；非结果页恢复正常内边距 |
| 键盘 | ≤12 次 Tab 可聚焦；`outline: solid 3px` 可见 |
| 答题行为 | 答 3 题后聚焦出口，`answers.length` 前后均为 3；10 题走完仍到结果屏且出口可用 |
| 真实点击 | 落点是 `APP_SPA_ROOT_MARKER`（App 根），非 404、非官网 |

一次修正：先前那条断言搜的是**整个文件**，误伤了我写在 `discover.html` 里解释「官网副本写返回官网、App 副本不能照抄」的注释。已改为只看 `.back-link` 自身的文案，并补了一条 DOM 层断言查渲染后的 `innerText`。

### 门禁与边界

```
verify:local-release      PASS (exit 0)
  presence 54/54 · reading 44/44 · rooms render 51/51
  prayer phase5 24/24 · system room moderator 26/26
canonical amas.sqlite（原始绝对路径，前后各读一次）
  458752 B · mtime 2026-09-10 17:31:06 · sha256 8de2d501…c8200 · CHANGED: NO
```

无 live 写入 · 无身份改动 · 0027 未碰 · 无存储重构 · 无部署 · Website 仓只读未改 · `.gitignore` 未改未提交 · 本会话未推 main。回归脚本重新生成的截图与快照行尾变动**未纳入本次提交**。

### 顺带应用的更正

`APP-RELEASE-READINESS-HANDOFF.md` 里我原先把 #12 与 RB-25 / RB-27 一起归在「已过期状态」下 —— 这个归类是错的。已拆成两节：§4.1 只有 #12 属记忆与代码事实不符；§4.2 明确 RB-25 / RB-27 是**仍然成立的刻意债**，本轮实测证实的是「债仍在」而非「已修」，且「当前没有使用方」恰恰是债的内容本身、不是关闭理由。正确状态为 OPEN（刻意保留），处置需单独授权。

等待复核。