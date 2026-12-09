/**
 * 外观：跟随系统 / 浅色 / 深色（U-05）。
 *
 * 颜色本身都在 styles/theme.mjs：<html data-theme="dark"> 时换一套 CSS 变量，页面代码不用管。
 * 这里只做三件事：记住用户的选择、跟随系统切换时更新 data-theme、让手机状态栏的字跟着变色。
 *
 * index.html 里有一段同样逻辑的内联脚本，在页面画出来之前就标好 data-theme，避免深色手机上先闪一下白。
 */
import { useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

/** 存在本机的键。index.html 的内联脚本也读它，改名要两处一起改。 */
export const THEME_KEY = 'amas_theme';

const darkQuery = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(pref: ThemePref = getThemePref()): Theme {
  if (pref !== 'system') return pref;
  return darkQuery()?.matches ? 'dark' : 'light';
}

export const currentTheme = (): Theme =>
  (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark') ? 'dark' : 'light';

/* ── 状态栏 ─────────────────────────────────────────────────────────────── */

/** 某个页面顶部是深色大图时（首页），要求状态栏用浅色字；离开时还回 null。 */
let statusOverride: Theme | null = null;

/** 状态栏的字该是什么颜色：页面要求的优先，否则深色外观用浅字、浅色外观用深字。 */
export const statusBarText = (): Theme => statusOverride ?? (currentTheme() === 'dark' ? 'light' : 'dark');

async function syncStatusBar() {
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    // Capacitor 的 Style 按「背景」命名：浅色字 = Style.Dark
    await StatusBar.setStyle({ style: statusBarText() === 'light' ? Style.Dark : Style.Light });
  } catch {
    /* 不在原生壳里 */
  }
}

export function setStatusBarOverride(text: Theme | null) {
  statusOverride = text;
  void syncStatusBar();
}

/* ── 应用与切换 ─────────────────────────────────────────────────────────── */

const listeners = new Set<(pref: ThemePref) => void>();

function apply(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  void syncStatusBar();
}

/** 存下选择并立即生效。存不进去（隐私模式等）时这次仍生效，返回 false。 */
export function setThemePref(pref: ThemePref): boolean {
  let saved = true;
  try {
    if (pref === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    saved = false;
  }
  apply(resolveTheme(pref));
  listeners.forEach(l => l(pref));
  return saved;
}

/** 启动时调用一次：标好深浅色，并在「跟随系统」时随系统切换。返回停止监听的函数。 */
export function startThemeSync(): () => void {
  apply(resolveTheme());
  const q = darkQuery();
  const onChange = () => { if (getThemePref() === 'system') apply(resolveTheme('system')); };
  q?.addEventListener?.('change', onChange);
  return () => q?.removeEventListener?.('change', onChange);
}

/** 设置页用：当前选择与修改函数。 */
export function useThemePref(): [ThemePref, (p: ThemePref) => boolean] {
  const [pref, setPref] = useState<ThemePref>(getThemePref);
  useEffect(() => {
    listeners.add(setPref);
    return () => { listeners.delete(setPref); };
  }, []);
  return [pref, setThemePref];
}
