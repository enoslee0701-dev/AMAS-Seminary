/**
 * U-02 颜色令牌：Tailwind 的颜色一律经 CSS 变量，按背景 / 文字 / 边框分开；
 * 浅色下变量等于调色板原值（页面不变），深色下按规则换算且对比度够。
 */
import { describe, expect, it } from 'vitest';
import { PALETTE, DARK, cssVariables, darkValue, tailwindTheme, themeBase } from '../../styles/theme.mjs';

const rgb = (h: string) => {
  const x = h.replace('#', '');
  return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16));
};
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const channels = (h: string) => rgb(h).join(' ');

describe('颜色令牌', () => {
  it('Tailwind 的背景、文字、边框各取各的变量', () => {
    const t = tailwindTheme() as unknown as Record<string, Record<string, Record<string, string> & string>>;
    expect(t.backgroundColor.white).toBe('rgb(var(--bg-white) / <alpha-value>)');
    expect(t.textColor.slate['900']).toBe('rgb(var(--fg-slate-900) / <alpha-value>)');
    expect(t.borderColor.slate['200']).toBe('rgb(var(--bd-slate-200) / <alpha-value>)');
    expect(t.gradientColorStops.blue['900']).toBe('rgb(var(--bg-blue-900) / <alpha-value>)');
    // 没写颜色的 border 仍是 Tailwind 原来的 gray-200
    expect(cssVariables().light['--border-default']).toBe(channels('#e5e7eb'));
  });

  it('浅色：每个变量都等于调色板原值', () => {
    const { light } = cssVariables();
    for (const [name, hex] of Object.entries(PALETTE as Record<string, string>)) {
      expect(light[`--c-${name}`]).toBe(channels(hex));
      for (const r of ['bg', 'fg', 'bd']) expect(light[`--${r}-${name}`]).toBe(`var(--c-${name})`);
    }
  });

  it('深色：每个变量都有值，且白底变暗、深字变浅', () => {
    const { dark } = cssVariables();
    for (const name of Object.keys(PALETTE)) {
      for (const r of ['bg', 'fg', 'bd']) expect(dark[`--${r}-${name}`], `${r}-${name}`).toMatch(/^\d+ \d+ \d+$/);
    }
    expect(lum(darkValue('white', 'bg'))).toBeLessThan(0.05);
    expect(lum(darkValue('slate-900', 'fg'))).toBeGreaterThan(0.6);
  });

  it('深色：常见的「深字 + 浅底」组合对比度都不低于 4.5', () => {
    const families = ['slate', 'blue', 'amber', 'rose', 'emerald', 'purple', 'indigo', 'red', 'orange', 'cyan', 'violet', 'teal', 'sky'];
    const bad: string[] = [];
    for (const f of families) {
      for (const fg of ['600', '700', '800', '900']) {
        for (const bg of ['white', `${f}-50`, `${f}-100`]) {
          const c = contrast(darkValue(`${f}-${fg}`, 'fg'), darkValue(bg, 'bg'));
          if (c < 4.5) bad.push(`text-${f}-${fg} on bg-${bg}: ${c.toFixed(2)}`);
        }
      }
      // 白字按钮：深色下白字照样清楚（彩色系底色不变；slate 略提亮，好与深色页面分开）
      for (const bg of ['700', '800', '900']) {
        const c = contrast('#ffffff', darkValue(`${f}-${bg}`, 'bg'));
        if (c < Math.min(4.5, contrast('#ffffff', (PALETTE as Record<string, string>)[`${f}-${bg}`]))) bad.push(`text-white on bg-${f}-${bg}: ${c.toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('始终是深色的区域（启动页、深色大图卡片）加 .keep-colors，里面的颜色不随深色模式变', () => {
    const base = themeBase();
    const { light, dark } = cssVariables();
    const lightSel = Object.keys(base).find(s => s.split(',').map(x => x.trim()).includes('.keep-colors'));
    expect(lightSel).toBeTruthy();
    expect(lightSel!.split(',').map(x => x.trim())).toContain(':root');
    expect(base[lightSel!]).toEqual(light);
    expect(base[':root[data-theme="dark"]']).toEqual(dark);
  });

  it('深色：正文和次要文字在页面底色与卡片上都清楚', () => {
    for (const bg of [DARK.page, DARK.card, DARK.raised]) {
      expect(contrast(darkValue('slate-900', 'fg'), bg)).toBeGreaterThan(12);
      expect(contrast(darkValue('slate-600', 'fg'), bg)).toBeGreaterThan(4.5);
      expect(contrast(darkValue('slate-500', 'fg'), bg)).toBeGreaterThan(4.5);
    }
  });
});
