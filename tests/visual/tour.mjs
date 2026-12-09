#!/usr/bin/env node
/**
 * 逐页截图与实测（U-01）。不是自动化测试，是改界面时用来对照的工具。
 *
 * 做三件事：
 *   1. 按 tests/visual/screens.mjs 里的步骤打开每一屏，截首屏图；
 *   2. 量这一屏所有看得见的文字：实际字号、文字颜色与背后底色的对比度；
 *      以及页面里用到的全部颜色值与圆角（含没滚到的部分）；
 *   3. 结果写成 <out>/<scheme>/<屏名>.png 与 <out>/<scheme>/report.json。
 *
 * 用法：
 *   node tests/visual/tour.mjs --out <目录> [--scheme light|dark|both] [--only 屏名,屏名] [--base http://127.0.0.1:5173]
 * 不给 --base 时自己起一个 vite 开发服务器。不连任何后端：数据取不到时看到的正是最差的一屏。
 *
 * 比对两次截图：node tests/visual/diff.mjs <目录A> <目录B> [--out 差异图目录]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { requireChrome } from '../../scripts/helpers/chrome.mjs';
import { SCREENS } from './screens.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const OUT = path.resolve(arg('out', path.join(ROOT, 'logs/visual')));
const SCHEMES = arg('scheme', 'light') === 'both' ? ['light', 'dark'] : [arg('scheme', 'light')];
const ONLY = arg('only', '') ? new Set(arg('only', '').split(',')) : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** iPhone 15 Pro 的 CSS 像素。2 倍图够看清，文件也不至于太大。 */
const VIEWPORT = { width: 393, height: 852, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

async function startVite() {
  const port = await new Promise((res, rej) => {
    const s = net.createServer(); s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const vite = spawn(process.execPath,
    ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    /* 后端地址置空：本机 .env.local 指向的局域网地址连不上时，每个请求都要等超时，截图会截到加载中。 */
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, VITE_API_BASE_URL: '' } });
  let out = '';
  vite.stdout.on('data', c => { out += c; });
  vite.stderr.on('data', c => { out += c; });
  for (let i = 0; i < 80 && !out.includes('ready in'); i++) await sleep(250);
  if (!out.includes('ready in')) throw new Error(`vite 没起来：\n${out}`);
  return { base: `http://127.0.0.1:${port}`, stop: () => vite.kill() };
}

/** 本机塞一个会话（不起后端）。与 scripts/verify-ios-shell.mjs 相同：占位值，不碰真实身份。 */
function seedSession(session) {
  localStorage.clear();
  localStorage.setItem('amas_lang', 'zh-CN');
  if (!session) return;
  const user = { id: 'visual-tour', name: '截图探针', email: 'probe@example.test', role: session };
  const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id, exp })}.placeholder-signature`;
  localStorage.setItem('amas_access_token', JSON.stringify(token));
  localStorage.setItem('amas_user', JSON.stringify(user));
  localStorage.setItem('amas_current_user', JSON.stringify({ ...user, avatar: '' }));
}

/** 在页面里执行一步。找不到要点的东西就抛错，不悄悄跳过。 */
async function runStep(page, step) {
  if (step.wait) { await sleep(step.wait); return; }
  if (step.scroll != null) {
    await page.evaluate((y) => {
      const scrollers = [...document.querySelectorAll('*')].filter(el => {
        const s = getComputedStyle(el);
        return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4;
      });
      const target = scrollers.sort((a, b) => b.clientHeight - a.clientHeight)[0] || document.scrollingElement;
      target.scrollTop = y;
    }, step.scroll);
    await sleep(400);
    return;
  }
  const spec = step.click || step.tab;
  const found = await page.evaluate((s, isTab) => {
    const re = new RegExp(s);
    const vis = el => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
    };
    const label = el => (el.getAttribute('aria-label') || el.innerText || el.textContent || '').replace(/\s+/g, '');
    const els = [...document.querySelectorAll('button, a, [role="button"], [role="tab"], [tabindex="0"]')].filter(vis);
    let hit = els.filter(e => (isTab ? label(e) === s : re.test(label(e))));
    if (isTab) {
      const vh = window.innerHeight;
      hit = hit.filter(e => e.getBoundingClientRect().top > vh - 140);
    }
    /* 最贴切的那个：文字最短的（不是包着它的整张卡片）。 */
    hit.sort((a, b) => label(a).length - label(b).length);
    if (!hit[0]) return false;
    hit[0].scrollIntoView({ block: 'center' });
    hit[0].click();
    return true;
  }, spec, !!step.tab);
  if (!found) throw new Error(`找不到可点的「${spec}」`);
  await sleep(step.after ?? 700);
}

/**
 * 让同一版本两次截图一致：动画与过渡直接跳到结束状态，光标不闪，图片全部解码完，
 * 然后再等两帧。否则比对时满屏都是「动画走到一半」造成的差异。
 */
async function settle(page) {
  await page.addStyleTag({ content: `*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:0s!important;transition-delay:0s!important;caret-color:transparent!important;scroll-behavior:auto!important}` });
  await page.waitForNetworkIdle({ idleTime: 300, timeout: 3000, concurrency: 2 }).catch(() => {});
  /* 懒加载、不在首屏的图片永远不会 load —— 每张最多等 1.5 秒。 */
  await page.evaluate(async () => {
    const cap = p => Promise.race([p, new Promise(r => setTimeout(r, 1500))]);
    await Promise.all([...document.images].map(i => cap(i.complete ? i.decode().catch(() => {}) : new Promise(r => { i.addEventListener('load', r); i.addEventListener('error', r); }))));
    await cap(document.fonts.ready);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await sleep(800);
}

/** 量这一屏。 */
function measure() {
  const parse = (c) => {
    const m = c && c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = ({ r, g, b }) => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const blend = (top, under) => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a), a: 1,
  });
  /**
   * 文字正下方的底色：取文字中心点上叠着的各层（elementsFromPoint，按实际叠放顺序，
   * 盖在上面的浮层、绝对定位的图片都算），从文字往下找到第一层不透明底色为止。
   * 中途碰到图片、视频、画布或渐变就说不清，返回 null —— 与审查时的口径一致：这类不计入。
   */
  const backdrop = (el, r) => {
    const x = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1);
    const y = Math.min(Math.max(r.top + r.height / 2, 0), vh - 1);
    const stack = document.elementsFromPoint(x, y);
    const start = stack.indexOf(el);
    const layers = [];
    for (const n of start >= 0 ? stack.slice(start) : [el]) {
      if (n !== el && el.contains(n)) continue;
      if (/^(IMG|VIDEO|CANVAS|svg|IFRAME)$/.test(n.tagName)) return null;
      const s = getComputedStyle(n);
      if (s.backgroundImage && s.backgroundImage !== 'none') return null;
      const c = parse(s.backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    const htmlBg = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (htmlBg && htmlBg.a >= 1) base = htmlBg;
    return layers.reverse().reduce((acc, l) => blend(l, acc), base);
  };

  const vh = window.innerHeight; const vw = window.innerWidth;
  const sizes = {}; const low = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || s.visibility === 'hidden' || Number(s.opacity) === 0) continue;
    if (el.closest('[aria-hidden="true"]')) continue;
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    const px = Math.round(parseFloat(s.fontSize) * 10) / 10;
    sizes[px] = (sizes[px] || 0) + 1;
    const fg = parse(s.color); const bg = backdrop(el, r);
    if (fg && bg) {
      const c = ratio(blend(fg, bg), bg);
      const large = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700);
      if (c < (large ? 3 : 4.5)) low.push({ text: t.textContent.trim().slice(0, 20), ratio: Math.round(c * 100) / 100, px, color: s.color, bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})` });
    }
  }
  const colors = {}; const radii = {};
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el);
    const add = (c) => { if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') colors[c] = (colors[c] || 0) + 1; };
    if (el.childNodes.length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) add(s.color);
    add(s.backgroundColor);
    if (parseFloat(s.borderTopWidth) > 0) add(s.borderTopColor);
    for (const m of (s.backgroundImage || '').matchAll(/rgba?\([^)]+\)/g)) add(m[0]);
    const rad = s.borderTopLeftRadius;
    if (rad && rad !== '0px') radii[rad] = (radii[rad] || 0) + 1;
  }
  /* 这一屏能点的东西，写 screens.mjs 时照着找下一步点哪里。 */
  const clickable = [...document.querySelectorAll('button, a, [role="button"], [role="tab"]')]
    .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
    .map(el => (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, '').slice(0, 16))
    .filter(Boolean);
  return { sizes, lowContrast: low, colors, radii, clickable };
}

const { base, stop } = arg('base') ? { base: arg('base'), stop: () => {} } : await startVite();
const browser = await puppeteer.launch({ executablePath: requireChrome(), headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb', '--disable-partial-raster', '--disable-features=PaintHolding'], protocolTimeout: 60000 });
let failed = 0;
try {
  for (const scheme of SCHEMES) {
    const dir = path.join(OUT, scheme);
    fs.mkdirSync(dir, { recursive: true });
    const report = {};
    for (const screen of SCREENS) {
      if (ONLY && !ONLY.has(screen.name)) continue;
      const page = await browser.newPage();
      await page.setViewport(VIEWPORT);
      await page.emulateMediaFeatures([
        { name: 'prefers-color-scheme', value: scheme },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ]);
      const errors = [];
      page.on('pageerror', e => errors.push(String(e.message || e)));
      try {
        await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
        await page.evaluate(seedSession, screen.session === undefined ? 'student' : screen.session);
        await page.evaluate((extra) => { for (const [k, v] of Object.entries(extra || {})) localStorage.setItem(k, v); }, screen.storage);
        await page.reload({ waitUntil: 'networkidle2' });
        await sleep(600);
        if (!screen.keepSplash) {
          await page.evaluate(() => {
            const cta = [...document.querySelectorAll('button')].find(b => /差遣我/.test(b.innerText || ''));
            if (cta) cta.click();
          });
          await sleep(900);
        }
        for (const step of screen.steps || []) await runStep(page, step);
        await settle(page);
        await page.screenshot({ path: path.join(dir, `${screen.name}.png`) });
        report[screen.name] = { ...(await page.evaluate(measure)), errors };
        console.log(`  ok    ${scheme} ${screen.name}`);
      } catch (e) {
        failed++;
        report[screen.name] = { failed: String(e.message || e), errors };
        console.log(`  FAIL  ${scheme} ${screen.name} — ${e.message || e}`);
      } finally {
        await page.close();
      }
    }
    /* 汇总：所有屏合起来的字号种类、颜色种类、对比度不足条数。 */
    const all = { sizes: new Set(), colors: new Set(), radii: new Set(), low: 0 };
    for (const r of Object.values(report)) {
      if (r.failed) continue;
      Object.keys(r.sizes).forEach(s => all.sizes.add(Number(s)));
      Object.keys(r.colors).forEach(c => all.colors.add(c));
      Object.keys(r.radii).forEach(c => all.radii.add(c));
      all.low += r.lowContrast.length;
    }
    const summary = {
      screens: Object.keys(report).length,
      failedScreens: Object.entries(report).filter(([, r]) => r.failed).map(([k]) => k),
      fontSizes: [...all.sizes].sort((a, b) => a - b),
      colorCount: all.colors.size,
      radii: [...all.radii],
      lowContrast: all.low,
    };
    fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ summary, screens: report }, null, 1));
    console.log(`${scheme}: ${summary.screens} 屏，字号 ${summary.fontSizes.length} 种 [${summary.fontSizes.join(', ')}]，颜色 ${summary.colorCount} 种，对比度不足 ${summary.lowContrast} 处，失败 ${summary.failedScreens.length}`);
  }
} finally {
  await browser.close();
  stop();
}
process.exit(failed ? 1 : 0);
