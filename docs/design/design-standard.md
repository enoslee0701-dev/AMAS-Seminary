# AMAS App 设计规范

写给改界面的人。新页面照这里做；改旧页面时，碰到不一样的顺手改过来。

## 用现成的组件

| 要做什么 | 用哪个 |
|---|---|
| 弹窗、底部面板、全屏表单 | `components/ui/Dialog.tsx`（`placement="center" / "sheet" / "full"`） |
| 一闪而过的提示 | `components/ui/Toast.tsx`（`useToast` 或 `<Toast message>`） |
| 子页面顶部的返回 + 标题 | `components/ui/PageHeader.tsx`，正文用 `pt-content-safe` 或 `<PageHeaderSpacer />` 让出位置 |
| 整张卡片可以点 | `{...press(fn)}`（`components/ui/press.ts`） |
| 图标按钮太小 | 加 `.tap`，点按区域会补到 44×44，外观不变 |

弹窗已经处理好：读屏名称、Esc 与安卓返回键关闭、焦点进出、背景不滚动、不被底部标签栏盖住。不要另写一套遮罩。

## 字号

全 App 只用 6 种（`styles/theme.mjs` 的 `FONT_SIZES`）：

| 用途 | 大小 | 类名 |
|---|---|---|
| 说明、标签（最小） | 12px | `text-xs` / `text-[12px]` |
| 次要文字 | 14px | `text-sm` / `text-[14px]` |
| 正文、按钮、输入框 | 16px | `text-base` / `text-[16px]` |
| 页面标题、卡片标题 | 18px | `text-lg` / `text-[18px]` |
| 大标题（一页最多一个） | 24px | `text-2xl` / `text-[24px]` |
| 启动页、大数字 | 30px | `text-3xl` / `text-[30px]` |

不用 `text-xl`、`clamp()` 或别的数值。正文行高 1.6 以上。输入框 16px，iPhone 才不会自动放大页面。经文阅读里用户自己调的字号不在此列。

## 颜色

全 App 的颜色只在 `styles/theme.mjs` 里定义一次。页面里写 Tailwind 类名，或在 `style` 里写 CSS 变量，不写十六进制色值。

| 用途 | 类名 |
|---|---|
| 主色（学院深蓝 #04285F）：主要按钮、标题强调、选中 | `bg-navy-900` / `text-navy-900`，选中底色 `bg-blue-50` |
| 学院金：深底上的字与线、强调 | `text-gold-300`（深底）、`text-gold-700`（浅底）、`bg-gold-500` |
| 链接、可点的文字 | `text-blue-600` / `text-blue-700` |
| 正文 | `text-slate-900`、`text-slate-800` |
| 次要文字 | `text-slate-600`（不要更浅） |
| 边框 | `border-slate-200`，输入框 `border-slate-300` |
| 页面底色 | `bg-slate-50`，卡片 `bg-white` |
| 危险操作 | `bg-rose-700` |
| 提醒 | `text-amber-800` |
| 分类色（口袋神学、课程卡片） | `sage`（绿）、`plum`（紫）、`wine`（酒红）、`gold`、`navy` 各 50–950 |

可用的色系：学院的 `navy` `gold` `sage` `plum` `wine`，以及 Tailwind 的 `slate` `stone` `blue` `amber` `rose` `emerald` `purple` `indigo` `red` `orange` `cyan` `violet` `teal` `sky`，每个 50–950 十一级，外加 `white` `black`。

写在 `style` 里时，按用途选变量，深色模式靠它自动换色：

| 用途 | 写法 |
|---|---|
| 文字、图标 | `color: 'rgb(var(--fg-slate-900))'` |
| 底色、渐变 | `background: 'rgb(var(--bg-white) / .9)'` |
| 边框、分隔线 | `border: '1px solid rgb(var(--bd-slate-200))'` |
| 深浅色下都不变（阴影、始终是深色的启动页） | `rgb(var(--c-gold-300) / .4)` |

同一个颜色既做按钮底色、又做文字时要分开写：深色模式下 `--fg-navy-900` 会变成浅蓝，`--bg-navy-900` 仍是深蓝。半透明的纯黑、纯白（阴影、照片上的蒙层）可以直接写 `rgba(0,0,0,.6)`。

## 深色模式

「我的 → 设置 → 外观」可选跟随系统 / 浅色 / 深色，默认跟随系统。按上面的写法取颜色，深色模式不用另写。

- 本来就是深色的区域（启动页、深色大图或深蓝底的卡片）在最外层加 `className="keep-colors"`：里面的颜色保持原样，金色按钮不会被压暗。
- 渐变填色的文字（`backgroundClip: 'text'`）用 `--c-` 变量。
- 进度条的填充用 `rgb(var(--fg-navy-900))`，深色下才看得见。
- 改完用 `node tests/visual/tour.mjs --out <目录> --scheme dark` 截图看一遍。

文字与底色的对比度不低于 4.5:1。不靠颜色单独表达意思。

## 形状与间距

- 圆角只用 5 种加胶囊：细条 `rounded`（4），小标签 `rounded-lg`（8），按钮、输入框 `rounded-xl`（12），卡片 `rounded-2xl`（16），弹窗、大卡 `rounded-3xl`（24），胶囊与圆 `rounded-full`。写在 `style` 里也只用这几个数。
- 阴影只给浮在页面上的东西（弹窗、提示）。卡片用边框。
- 页面左右留白 16px，卡片之间 12–16px。
- 可点的东西至少 44×44；主要按钮高 48px。一屏只有一个主要按钮。

## 文字

- 说清楚发生了什么、接下来能做什么。没连上就说没连上，不说「成功」。
- 功能还没接通就不放入口，或照实写明。不放示例人物、示例数字。
- 图标不代替文字。装饰性的英文小标题、渐变、光斑不加。

## 自动检查

`tests/scripts/accessibleNames.test.ts` 与 `tests/scripts/designStandard.test.ts` 会拦住：没有名称的图标按钮、用 `div` 冒充的按钮、规范以外的字号与圆角、另写的弹窗遮罩、写死的颜色值、同一件事两种说法（如「退出登录」）。

改界面前后可以逐页截图对照：`node tests/visual/tour.mjs --out <目录> --scheme both`，再用 `node tests/visual/diff.mjs <改前> <改后>` 比对。
