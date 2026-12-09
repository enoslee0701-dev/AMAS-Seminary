import type React from 'react';

// AMAS 祷告室 · 唯一色彩规范
//
// 所有祷告室相关组件（面板、操作栏、Bottom Sheet、共用弹窗的 prayer 变体）
// 只从这里取色。硬编码色值一律视为回归。
//
// 三层视觉原则：
//   1. 晨光背景（PAGE）
//   2. 重点白卡（CARD）—— 只给「本次祷告主题」和「代祷墙」
//   3. 直接落在背景上的辅助内容 —— 成员、祷告次序、快捷入口，不再用厚卡

export const PT = {
  /** 晨光背景 */
  page: 'rgb(var(--bg-stone-50))',
  /** 重点白卡 */
  card: 'rgb(var(--bg-white))',
  /** 主深蓝：标题与正文强调 */
  navy: 'rgb(var(--fg-navy-900))',
  /** 古金：次级强调、序号、可点击的文字动作 */
  gold: 'rgb(var(--fg-gold-700))',
  /** 鼠尾草绿：装饰与柔和图标底 */
  sage: 'rgb(var(--fg-sage-700))',
  /** 分割线 */
  divider: 'rgb(var(--bd-gold-100))',

  // ---- 由上面派生的层次色，避免各处自行调 alpha ----
  /** 正文 */
  body: 'rgb(var(--fg-slate-600))',
  /** 次要说明 */
  muted: 'rgb(var(--fg-slate-600))',
  /** 最弱：占位、时间戳 */
  faint: 'rgb(var(--fg-slate-600))',

  /** 在线状态点：**刻意保持高饱和**，Sage 在白卡上辨识度不足 */
  online: 'rgb(var(--bg-emerald-500))',

  // ---- 极浅底色（用于图标圆底、tag、按钮静息态）----
  goldWash: 'rgb(var(--bg-gold-50))',
  navyWash: 'rgb(var(--bg-navy-50))',
  sageWash: 'rgb(var(--bg-sage-50))',
  neutralWash: 'rgb(var(--bg-stone-100))',

  // ---- 同一颜色做底色 / 描边时用这些（深色模式下文字色会变浅，底色不变）----
  navyFill: 'rgb(var(--bg-navy-900))',
  goldFill: 'rgb(var(--bg-gold-700))',
  sageFill: 'rgb(var(--bg-sage-700))',
  faintFill: 'rgb(var(--bg-slate-500))',
  dividerFill: 'rgb(var(--bg-gold-100))',
  pageRing: 'rgb(var(--bd-stone-50))',
  faintLine: 'rgb(var(--bd-slate-500))',
  goldLine: 'rgb(var(--bd-gold-700))',
} as const;

/** 白卡：圆角 18–22，阴影极浅。祷告室只有两处配用它。 */
export const prayerCard: React.CSSProperties = {
  background: PT.card,
  borderRadius: 16,
  boxShadow: '0 1px 2px rgb(var(--c-navy-900) / .04), 0 6px 18px rgb(var(--c-navy-900) / .05)',
};

/** 辅助内容：不给卡，只给一条极浅的分隔或完全裸露在背景上。 */
export const prayerSection: React.CSSProperties = {
  borderRadius: 16,
};

/** 共用弹窗的主题变体。default 保持原深色，prayer 走浅色。 */
export type RoomVariant = 'default' | 'prayer';

export interface VariantTokens {
  sheetBg: string;
  pageBg: string;
  text: string;
  subText: string;
  divider: string;
  accent: string;
  inputBg: string;
  itemHover: string;
}

export const VARIANT: Record<RoomVariant, VariantTokens> = {
  default: {
    sheetBg: 'rgb(var(--c-slate-950))',
    pageBg: 'rgb(var(--c-slate-950))',
    text: 'rgb(var(--c-white))',
    subText: 'rgb(var(--c-white) / .55)',
    divider: 'rgb(var(--c-white) / .08)',
    accent: 'rgb(var(--c-blue-400))',
    inputBg: 'rgb(var(--c-white) / .06)',
    itemHover: 'rgb(var(--c-white) / .05)',
  },
  prayer: {
    sheetBg: PT.card,
    pageBg: PT.page,
    text: PT.navy,
    subText: PT.muted,
    divider: PT.divider,
    accent: PT.gold,
    inputBg: PT.neutralWash,
    itemHover: PT.neutralWash,
  },
};

/** 所有全屏 modal / sheet 的宽度约束。桌面预览也必须居中，不许横铺。 */
export const MODAL_WIDTH = 'max-w-md mx-auto';
