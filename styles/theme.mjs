/**
 * 全 App 的颜色，只在这里定义（U-02）。
 *
 * ## 怎么用
 * 页面里照常写 Tailwind 类名：`bg-white`、`text-slate-900`、`border-amber-200`……
 * 这些类名不再直接是颜色值，而是取 CSS 变量，并且**按用途分开**：
 *
 *   --bg-<色>-<深浅>   背景、渐变
 *   --fg-<色>-<深浅>   文字、图标（fill / stroke）、占位文字
 *   --bd-<色>-<深浅>   边框、分隔线、描边（ring / outline）
 *
 * 浅色时三者都等于调色板原值，页面与改之前逐像素一致。
 * 深色时三者各自换算（见下面 darkValue）：背景压暗，深色文字变浅，浅色边框压暗。
 * 同一个 `blue-900` 做按钮底色时深色模式仍是深蓝，做文字时变成浅蓝 —— 所以要分开。
 *
 * 写在 style={{ }} 里的颜色同理：用 `var(--fg-slate-900)`、`rgb(var(--bg-white) / .6)`，
 * 不写十六进制。检查脚本 tests/scripts/designStandard.test.ts 会拦。
 */
import twColors from 'tailwindcss/colors.js';

const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];

/** 页面里实际用到的 Tailwind 色系。要加新的色系，加在这里。 */
const TW_FAMILIES = ['slate', 'stone', 'blue', 'amber', 'rose', 'emerald', 'purple', 'indigo', 'red', 'orange', 'cyan', 'violet', 'teal', 'sky'];

/**
 * 学院自己的颜色，取自页面里原来用的值（U-03）：
 *   navy —— 校徽、首页大图上的深蓝。900 = #04285F 是学院主色。
 *   gold —— 校名与强调用的金色。300 = #E8C98C（深底上的金字），500 = #C99A45，700 = #8A6116（浅底上的金字）。
 *   sage / plum / wine —— 口袋神学、课程分类卡片用的低饱和绿、紫、酒红。Tailwind 自带的同色系更鲜艳，
 *   直接套用会让这些页面变味，所以按原来的颜色另排了三套（亮度阶梯与 Tailwind 相同）。
 * 深浅排法与 Tailwind 相同：50 最浅，950 最深。
 */
const BRAND = {
  navy: { 50: '#f2f5fb', 100: '#e2e8f4', 200: '#cbd7ee', 300: '#9db4dc', 400: '#4f86c8', 500: '#2c55a6', 600: '#0f4690', 700: '#0a3878', 800: '#22345e', 900: '#04285f', 950: '#071a3c' },
  gold: { 50: '#fbf6ea', 100: '#f6ebd3', 200: '#f2d493', 300: '#e8c98c', 400: '#e1b75f', 500: '#c99a45', 600: '#a98230', 700: '#8a6116', 800: '#7a4a0f', 900: '#5c4a1e', 950: '#371607' },
  sage: { 50: '#f0f8e9', 100: '#dff0d0', 200: '#bde6bb', 300: '#85d799', 400: '#5cb974', 500: '#499a60', 600: '#3f8252', 700: '#3d6949', 800: '#2f573d', 900: '#204631', 950: '#062f1b' },
  plum: { 50: '#f7f3fd', 100: '#efe5f9', 200: '#e2d1f5', 300: '#c8b5f3', 400: '#a48ef5', 500: '#8a6ee3', 600: '#7a5dbb', 700: '#684a99', 800: '#56378e', 900: '#45257d', 950: '#30095d' },
  wine: { 50: '#fbf3f4', 100: '#f6e4e8', 200: '#fcccc5', 300: '#fca7a5', 400: '#f37189', 500: '#d2547c', 600: '#b04872', 700: '#963855', 800: '#832545', 900: '#6d1040', 950: '#4b0228' },
};
export const FAMILIES = [...Object.keys(BRAND), ...TW_FAMILIES];

/** 调色板：名字 → 十六进制。全 App 只用这些颜色。 */
export const PALETTE = {
  white: '#ffffff',
  black: '#000000',
  ...Object.fromEntries(Object.entries(BRAND).flatMap(([f, scale]) => SHADES.map(s => [`${f}-${s}`, scale[s]]))),
  ...Object.fromEntries(TW_FAMILIES.flatMap(f => SHADES.map(s => [`${f}-${s}`, twColors[f][s]]))),
};

/** Tailwind 预置的默认边框色（gray-200）与描边色（blue-500），没写颜色的 border / ring 用它们。 */
const DEFAULTS = { 'border-default': '#e5e7eb', 'ring-default': '#3b82f6' };

/* ── 深色怎么换算 ─────────────────────────────────────────────────────────── */

const hex2rgb = (h) => {
  const x = h.replace('#', '');
  const v = x.length === 3 ? x.split('').map(c => c + c).join('') : x;
  return [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16));
};
const rgb2hex = (c) => `#${c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
/** a 在 b 上按 t 的比例叠：t=1 全是 a。 */
const mix = (a, b, t) => rgb2hex(hex2rgb(a).map((v, i) => v * t + hex2rgb(b)[i] * (1 - t)));

/** 深色模式的几层底色。 */
export const DARK = {
  page: '#0b1220',    // 整页底色（浅色时是 slate-50 / #F7F6F3）
  card: '#141d2f',    // 卡片（浅色时是 white）
  raised: '#1c2638',  // 卡片里再浅一层（浅色时是 slate-100）
  text: '#e6eaf1',    // 正文（浅色时是 slate-900）
};

/** slate 在深色下的三套值。浅色里越浅的背景，深色里越接近页面底色。 */
const SLATE_DARK = {
  bg: { 50: DARK.page, 100: DARK.raised, 200: '#263247', 300: '#334158', 400: '#4a5872', 500: '#64748b', 600: '#475569', 700: '#3b4a63', 800: '#2c3a52', 900: '#243149', 950: '#1a2438' },
  fg: { 50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#7d889b', 500: '#8e99ab', 600: '#a7b1c1', 700: '#c2cad6', 800: '#d7dde7', 900: DARK.text, 950: '#f1f4f9' },
  bd: { 50: '#1a2335', 100: '#1f293b', 200: '#29344a', 300: '#36435b', 400: '#4f5d76', 500: '#64748b', 600: '#475569', 700: '#3b4a63', 800: '#2c3a52', 900: '#243149', 950: '#1a2438' },
};

/**
 * 一个颜色在深色模式、某种用途下的值。
 * 规则：
 *   背景 —— 浅的（50–400）换成「该色系的中间色淡淡地叠在卡片上」；深的（500 以上）不变，
 *          这样白字按钮在深色下照样清楚。
 *   文字 —— 深的（500 以上）换成同色系的浅色；浅的（400 以下）本来就写在深底上，不变。
 *   边框 —— 浅的压暗，深的不变。
 */
export function darkValue(name, role) {
  if (name === 'white') return { bg: DARK.card, fg: '#ffffff', bd: DARK.card }[role];
  if (name === 'black') return { bg: '#000000', fg: DARK.text, bd: '#000000' }[role];
  if (name === 'border-default') return SLATE_DARK.bd[200];
  if (name === 'ring-default') return PALETTE['blue-400'];
  const m = name.match(/^([a-z]+)-(\d+)$/);
  if (!m) return PALETTE[name];
  const [, fam, shadeStr] = m;
  const shade = Number(shadeStr);
  if (fam === 'slate') return SLATE_DARK[role][shade];
  const c = (s) => PALETTE[`${fam}-${s}`];
  if (role === 'bg') {
    const t = { 50: 0.1, 100: 0.16, 200: 0.24, 300: 0.34, 400: 0.5 }[shade];
    return t ? mix(c(500), DARK.card, t) : c(shade);
  }
  if (role === 'fg') {
    const to = { 500: 400, 600: 300, 700: 300, 800: 200, 900: 200, 950: 100 }[shade];
    return to ? c(to) : c(shade);
  }
  const t = { 50: 0.14, 100: 0.2, 200: 0.3, 300: 0.42 }[shade];
  return t ? mix(c(500), DARK.card, t) : c(shade);
}

/** 全 App 只用这 6 种字号（px）：说明与标签 12、次要文字 14、正文与按钮 16、页面标题 18、大标题 24、启动页与大数字 30。 */
export const FONT_SIZES = [12, 14, 16, 18, 24, 30];

/* ── 生成 CSS 变量与 Tailwind 主题 ───────────────────────────────────────── */

const channels = (hex) => hex2rgb(hex).join(' ');
const ROLES = ['bg', 'fg', 'bd'];

/** :root 与深色下的全部变量。 */
export function cssVariables() {
  const light = {}; const dark = {};
  for (const [name, hex] of Object.entries(PALETTE)) {
    light[`--c-${name}`] = channels(hex);
    for (const r of ROLES) {
      light[`--${r}-${name}`] = `var(--c-${name})`;
      dark[`--${r}-${name}`] = channels(darkValue(name, r));
    }
  }
  for (const [name, hex] of Object.entries(DEFAULTS)) {
    light[`--${name}`] = channels(hex);
    dark[`--${name}`] = channels(darkValue(name, 'bd'));
  }
  light['--app-bg'] = channels('#F7F6F3');
  dark['--app-bg'] = channels(DARK.page);
  return { light, dark };
}

/**
 * tailwind.config.js 用的基础样式。
 * 启动页、深色大图上的卡片这类「本来就是深色」的区域，在最外层加 class="keep-colors"：
 * 里面始终用浅色那套变量（也就是原设计的颜色），深色模式下金色按钮不会被压暗、深蓝字不会被提亮。
 */
export function themeBase() {
  const { light, dark } = cssVariables();
  return { ':root, .keep-colors': light, ':root[data-theme="dark"]': dark };
}

/** 某种用途的整套 Tailwind 颜色：`bg-slate-900` → rgb(var(--bg-slate-900) / 透明度)。 */
function roleColors(role) {
  const v = (name) => `rgb(var(--${role}-${name}) / <alpha-value>)`;
  const out = { transparent: 'transparent', current: 'currentColor', inherit: 'inherit', white: v('white'), black: v('black') };
  for (const f of FAMILIES) out[f] = Object.fromEntries(SHADES.map(s => [s, v(`${f}-${s}`)]));
  return out;
}

/** 放进 tailwind.config.js 的 theme。 */
export function tailwindTheme() {
  const bg = roleColors('bg'); const fg = roleColors('fg'); const bd = roleColors('bd');
  return {
    colors: roleColors('c'),
    backgroundColor: bg,
    gradientColorStops: bg,
    textColor: fg,
    placeholderColor: fg,
    fill: fg,
    stroke: fg,
    caretColor: fg,
    accentColor: fg,
    textDecorationColor: fg,
    borderColor: { ...bd, DEFAULT: 'rgb(var(--border-default) / <alpha-value>)' },
    divideColor: { ...bd, DEFAULT: 'rgb(var(--border-default) / <alpha-value>)' },
    outlineColor: bd,
    ringColor: { ...bd, DEFAULT: 'rgb(var(--ring-default) / <alpha-value>)' },
    ringOffsetColor: bd,
  };
}
