/**
 * U-05 深色模式：外观可选「跟随系统 / 浅色 / 深色」，默认跟随系统；
 * 选择存在本机；跟随系统时，手机切换深浅色 App 跟着变；手动选了就不再跟。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getThemePref, setThemePref, resolveTheme, startThemeSync, statusBarText, setStatusBarOverride } from '../../services/theme';

let systemDark = false;
let listeners: Array<() => void> = [];

beforeEach(() => {
  systemDark = false;
  listeners = [];
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() { return q.includes('dark') ? systemDark : false; },
    media: q,
    addEventListener: (_: string, fn: () => void) => { listeners.push(fn); },
    removeEventListener: (_: string, fn: () => void) => { listeners = listeners.filter(l => l !== fn); },
  }));
});
afterEach(() => { vi.unstubAllGlobals(); setStatusBarOverride(null); });

const flipSystem = (dark: boolean) => { systemDark = dark; listeners.forEach(l => l()); };

describe('外观', () => {
  it('默认跟随系统', () => {
    expect(getThemePref()).toBe('system');
    systemDark = true;
    expect(resolveTheme()).toBe('dark');
    systemDark = false;
    expect(resolveTheme()).toBe('light');
  });

  it('启动时按系统设置标好深浅色，系统切换后跟着变', () => {
    systemDark = true;
    const stop = startThemeSync();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    flipSystem(false);
    expect(document.documentElement.dataset.theme).toBe('light');
    stop();
  });

  it('手动选了深色：存在本机，系统再怎么切也不变', () => {
    const stop = startThemeSync();
    setThemePref('dark');
    expect(localStorage.getItem('amas_theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    flipSystem(false);
    expect(document.documentElement.dataset.theme).toBe('dark');
    setThemePref('system');
    expect(localStorage.getItem('amas_theme')).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('light');
    stop();
  });

  it('存储里是乱写的值就当跟随系统', () => {
    localStorage.setItem('amas_theme', 'purple');
    expect(getThemePref()).toBe('system');
  });

  it('状态栏文字：浅色页面用深字，深色页面用浅字；页面自己要求的优先', () => {
    const stop = startThemeSync();
    setThemePref('light');
    expect(statusBarText()).toBe('dark');
    setThemePref('dark');
    expect(statusBarText()).toBe('light');
    setThemePref('light');
    setStatusBarOverride('light'); // 首页顶部是深色大图
    expect(statusBarText()).toBe('light');
    setStatusBarOverride(null);
    expect(statusBarText()).toBe('dark');
    stop();
  });
});
