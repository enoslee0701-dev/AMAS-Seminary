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

| 用途 | 大小 |
|---|---|
| 页面标题 | 18px，粗体 |
| 大标题（一页最多一个） | 22–26px，粗体 |
| 正文、按钮 | 15–17px |
| 次要说明 | 13px |
| 最小 | 12px，再小不用 |

正文行高 1.6 以上。输入框用 16px，iPhone 才不会自动放大页面。

## 颜色

| 用途 | 类名 |
|---|---|
| 主色：主要按钮、选中 | `bg-blue-900` / `text-blue-900`，选中底色 `bg-blue-50` |
| 正文 | `text-slate-900`、`text-slate-800` |
| 次要文字 | `text-slate-600`（不要更浅） |
| 边框 | `border-slate-200`，输入框 `border-slate-300` |
| 页面底色 | `bg-slate-50`，卡片 `bg-white` |
| 危险操作 | `bg-rose-700` |
| 提醒 | `text-amber-800` |

文字与底色的对比度不低于 4.5:1。不靠颜色单独表达意思。

## 形状与间距

- 圆角：按钮、输入框 `rounded-xl`，卡片 `rounded-2xl`，弹窗 `rounded-3xl`。
- 阴影只给浮在页面上的东西（弹窗、提示）。卡片用边框。
- 页面左右留白 16px，卡片之间 12–16px。
- 可点的东西至少 44×44；主要按钮高 48px。一屏只有一个主要按钮。

## 文字

- 说清楚发生了什么、接下来能做什么。没连上就说没连上，不说「成功」。
- 功能还没接通就不放入口，或照实写明。不放示例人物、示例数字。
- 图标不代替文字。装饰性的英文小标题、渐变、光斑不加。

## 自动检查

`tests/scripts/accessibleNames.test.ts` 与 `tests/scripts/designStandard.test.ts` 会拦住：没有名称的图标按钮、用 `div` 冒充的按钮、小于 12px 的字、另写的弹窗遮罩。
