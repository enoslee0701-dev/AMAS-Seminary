#!/usr/bin/env node
/**
 * 比对两次 tour.mjs 的截图（U-01）：逐像素数出不一样的点。
 *
 *   node tests/visual/diff.mjs <目录A> <目录B> [--out 差异图目录] [--tolerance 0]
 *
 * 目录下按 <scheme>/<屏名>.png 一一对应。不引入图片库：在无头 Chrome 的画布里解码、比对。
 * 有差异时写一张差异图：与 A 相同的点淡化，不同的点标成品红。
 * 退出码：全部一致为 0，有任何不同为 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { requireChrome } from '../../scripts/helpers/chrome.mjs';

const [A, B] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const flag = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = flag('out', null);
const TOL = Number(flag('tolerance', '0'));
if (!A || !B) { console.error('用法：node tests/visual/diff.mjs <目录A> <目录B> [--out 目录]'); process.exit(2); }

const pairs = [];
for (const scheme of fs.readdirSync(A)) {
  const da = path.join(A, scheme); const db = path.join(B, scheme);
  if (!fs.statSync(da).isDirectory() || !fs.existsSync(db)) continue;
  for (const f of fs.readdirSync(da).filter(x => x.endsWith('.png'))) {
    if (fs.existsSync(path.join(db, f))) pairs.push({ scheme, f, a: path.join(da, f), b: path.join(db, f) });
    else console.log(`  缺少  ${scheme}/${f}（B 里没有）`);
  }
}

const browser = await puppeteer.launch({ executablePath: requireChrome(), headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
let differing = 0;
try {
  for (const p of pairs) {
    const res = await page.evaluate(async (a64, b64, tol, wantImage) => {
      const load = src => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
      const [ia, ib] = await Promise.all([load(`data:image/png;base64,${a64}`), load(`data:image/png;base64,${b64}`)]);
      if (ia.width !== ib.width || ia.height !== ib.height) return { sizeMismatch: true };
      const c = document.createElement('canvas'); c.width = ia.width; c.height = ia.height;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(ia, 0, 0); const da = x.getImageData(0, 0, c.width, c.height);
      x.clearRect(0, 0, c.width, c.height);
      x.drawImage(ib, 0, 0); const db = x.getImageData(0, 0, c.width, c.height);
      const out = x.createImageData(c.width, c.height);
      let n = 0; let maxD = 0;
      for (let i = 0; i < da.data.length; i += 4) {
        const d = Math.max(Math.abs(da.data[i] - db.data[i]), Math.abs(da.data[i + 1] - db.data[i + 1]), Math.abs(da.data[i + 2] - db.data[i + 2]));
        if (d > maxD) maxD = d;
        if (d > tol) { n++; out.data.set([255, 0, 200, 255], i); }
        else {
          const g = (da.data[i] + da.data[i + 1] + da.data[i + 2]) / 3;
          out.data.set([g, g, g, 60], i);
        }
      }
      let image = null;
      if (n && wantImage) { x.putImageData(out, 0, 0); image = c.toDataURL('image/png').split(',')[1]; }
      return { n, total: da.data.length / 4, maxD, image };
    }, fs.readFileSync(p.a).toString('base64'), fs.readFileSync(p.b).toString('base64'), TOL, !!OUT);
    if (res.sizeMismatch) { differing++; console.log(`  尺寸不同  ${p.scheme}/${p.f}`); continue; }
    if (res.n) {
      differing++;
      console.log(`  不同  ${p.scheme}/${p.f}  ${res.n} 点（${(res.n / res.total * 100).toFixed(3)}%，最大色差 ${res.maxD}）`);
      if (OUT) {
        fs.mkdirSync(path.join(OUT, p.scheme), { recursive: true });
        fs.writeFileSync(path.join(OUT, p.scheme, p.f), Buffer.from(res.image, 'base64'));
      }
    }
  }
} finally {
  await browser.close();
}
console.log(`${pairs.length} 张，${differing} 张不同`);
process.exit(differing ? 1 : 0);
