/**
 * U-05「我的 → 设置 → 外观」：三个选项，点了立即生效并记住；当前选中的那个读屏能读出来。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import AppearanceSetting from '../../components/ui/AppearanceSetting';

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const buttons = () => [...host.querySelectorAll('button')];

describe('外观设置', () => {
  it('有跟随系统、浅色、深色三项，默认选中跟随系统', () => {
    act(() => root.render(<AppearanceSetting />));
    expect(buttons().map(b => b.textContent)).toEqual(['跟随系统', '浅色', '深色']);
    expect(buttons().map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(host.textContent).toContain('外观');
  });

  it('点「深色」立即换成深色并记住', () => {
    act(() => root.render(<AppearanceSetting />));
    act(() => buttons()[2].click());
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('amas_theme')).toBe('dark');
    expect(buttons()[2].getAttribute('aria-pressed')).toBe('true');
    act(() => buttons()[1].click());
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('amas_theme')).toBe('light');
  });

  it('每个选项都不小于 44px 高', () => {
    act(() => root.render(<AppearanceSetting />));
    for (const b of buttons()) expect(b.className).toMatch(/min-h-\[44px\]/);
  });
});
