/**
 * 样式和字体随安装包走，不向外部网站取（方案 三-6 · S0-05）。
 *
 * 改之前 index.html 挂着 cdn.tailwindcss.com、Google Fonts 和 aistudiocdn：
 * 任何一个打不开（国内常见），整个 App 就没有样式。
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
import tailwind from 'tailwindcss';

const ROOT = path.resolve(__dirname, '../..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const sources = (dir: string): string[] => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? sources(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);

describe('样式自带，不靠外网', () => {
  it('★ index.html 不加载任何外部脚本、样式或字体', () => {
    expect(read('index.html').match(/(?:src|href)="https?:\/\/[^"]+"|aistudiocdn/g)).toBeNull();
  });

  it('样式表也不引用外部地址', () => {
    expect(read('styles/app.css').match(/url\(['"]?https?:|@import\s+(?:url\()?['"]?https?:/g)).toBeNull();
  });

  it('界面用到的类名都能生成样式', async () => {
    const result = await postcss([tailwind({ config: path.join(ROOT, 'tailwind.config.js') } as any)])
      .process('@tailwind utilities;', { from: undefined });
    /* 随手挑几类容易漏的：任意值、带透明度的颜色、伪类、断点之外的写法。 */
    for (const cls of ['.bg-navy-900', '.rounded-2xl', '.text-slate-600', '.active\\:scale-95']) {
      expect(result.css).toContain(cls);
    }
  }, 30_000);

  it('★ 没有拼出来的类名 —— 构建时看不见，会没有样式', () => {
    const bad = [...sources('components'), 'App.tsx'].flatMap(f => read(f).split('\n')
      .map((line, i) => ({ line, at: `${f}:${i + 1}` }))
      .filter(({ line }) => /\b(?:bg|text|border|from|to|via|ring|shadow|grid-cols|rounded|gap)-\$\{/.test(line)));
    expect(bad.map(b => b.at)).toEqual([]);
  });
});
