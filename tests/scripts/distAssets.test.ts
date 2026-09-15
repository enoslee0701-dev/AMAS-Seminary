import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * scripts/check-dist-assets.mjs —— 构建产物资源引用检查（T-021）。
 *
 * 用一个临时假产物目录钉住：哪些引用算本地、怎么解析、缺了怎么报。
 * 起因是 index.html 里那条 `<link rel="stylesheet" href="/index.css">`：
 * 文件从来不存在，vite 只警告一句，构建退出 0，上线 404。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'check-dist-assets.mjs');
const mod = await import('../../scripts/check-dist-assets.mjs') as {
  findMissingAssets: (root: string) => { missing: { from: string; ref: string }[]; checked: number };
};

let dist = '';
const write = (rel: string, content = '') => {
  const p = path.join(dist, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
};

beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'csc-dist-assets-'));
  write('assets/app.js', [
    'const a="/images/ok.png";',
    'const b="/images/gone.jpg";',
    'const api="/api/rooms";',                       // 没有资源扩展名：接口路径，不查
    'const tpl=`/images/${x}.png`;',                 // 模板拼接：看不见，不查
    'const q="/data/cuv.json?v=2";',
  ].join('\n'));
  write('assets/app.css', 'a{background:url(../images/ok.png)} b{background:url("data:image/png;base64,AA")}');
  write('images/ok.png');
  write('data/cuv.json', '{}');
  write('sub/page.html', '<a href="../index.html">回首页</a><img src="missing-local.png">');
  write('index.html', [
    '<link rel="stylesheet" href="/index.css">',
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="icon" href="data:image/svg+xml,%3Csvg%3E">',
    '<script type="module" src="/assets/app.js"></script>',
    '<link rel="stylesheet" href="/assets/app.css">',
    '<a href="/">回 App</a><a href="#top">顶部</a><a href="mailto:x@y.z">信</a>',
    '<img srcset="/images/ok.png 1x, /images/ok@2x.png 2x">',
  ].join('\n'));
});

afterAll(() => { fs.rmSync(dist, { recursive: true, force: true }); });

describe('check-dist-assets', () => {
  it('★ 逐条报出缺失的本地引用，外部 / data / 锚点 / 接口路径 / 模板拼接不算', () => {
    const { missing } = mod.findMissingAssets(dist);
    const got = missing.map(m => `${m.from} → ${m.ref}`).sort();
    expect(got).toEqual([
      'assets/app.js → /images/gone.jpg',
      'index.html → /images/ok@2x.png',
      'index.html → /index.css',
      'sub/page.html → missing-local.png',
    ].sort());
  });

  it('☐ 相对路径按所在文件目录解析；目录引用（href="/"）按 index.html 算；查询串不影响', () => {
    const { missing, checked } = mod.findMissingAssets(dist);
    const refs = missing.map(m => m.ref);
    expect(refs).not.toContain('../images/ok.png');
    expect(refs).not.toContain('../index.html');
    expect(refs).not.toContain('/');
    expect(refs).not.toContain('/data/cuv.json?v=2');
    expect(checked).toBeGreaterThanOrEqual(10);
  });

  it('☐ CLI：有缺失退出 1 并列出；补齐后退出 0；目录不存在退出 2', () => {
    const run = (dir: string) => spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });

    const bad = run(dist);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('index.html → /index.css');

    for (const rel of ['index.css', 'images/gone.jpg', 'images/ok@2x.png', 'sub/missing-local.png']) write(rel);
    const good = run(dist);
    expect(good.status, good.stderr).toBe(0);
    expect(good.stdout).toMatch(/^DIST_ASSETS OK: \d+ 处本地引用/);

    expect(run(path.join(dist, 'nope')).status).toBe(2);
  });
});

describe('源码 index.html 的本地引用（不用构建也能查，随 verify.sh 跑）', () => {
  it('★ 每个 / 开头的 src / href 都能在仓库根目录或 public/ 找到对应文件', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const refs = [...html.matchAll(/\s(?:src|href)\s*=\s*["'](\/[^"'#?]*)["']/gi)].map(m => m[1]);
    expect(refs.length).toBeGreaterThan(0);
    const dangling = refs.filter(r => r !== '/'
      && !fs.existsSync(path.join(ROOT, r))
      && !fs.existsSync(path.join(ROOT, 'public', r)));
    expect(dangling, `index.html 引用了不存在的文件：${dangling.join(', ')}`).toEqual([]);
  });
});
