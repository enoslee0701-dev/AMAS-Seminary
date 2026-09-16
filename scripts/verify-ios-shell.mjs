#!/usr/bin/env node
/**
 * iOS 原生外壳（`html.native-shell`）的布局验证 —— 不需要 Xcode（C-021）。
 *
 * ## 为什么要有它
 *
 * index.html 里那条刘海下限只在原生壳生效：
 *
 * ```
 * :root                { --safe-top: env(safe-area-inset-top, 0px); }
 * html.native-shell    { --safe-top: max(env(safe-area-inset-top, 47px), 47px); }
 * ```
 *
 * `native-shell` 这个类由内联脚本按 `window.Capacitor.isNativePlatform()` 加。
 * 普通浏览器里它**永远不会被加上**，所以 13 个 UI 流程脚本（375×720 触摸视口）
 * 一条都没走过这条分支 —— 顶栏会不会被灵动岛压住，本机从来没人验过，
 * 而真机验收又缺 Xcode / 设备（见 docs/csc/device-acceptance-prereqs-2026-09-16.md）。
 *
 * 这里在浏览器里把 Capacitor 存根注入到页面脚本之前，让它真的走原生分支，
 * 然后**量真实布局**：不是读 CSS 文本，是读 getBoundingClientRect / computedStyle。
 *
 * **这不是真机验收**，边界写清楚：
 *   · Safari/WebKit 的差异、真实 env(safe-area-inset-*)、键盘与手势条，这里都验不了
 *   · 无头 Chrome 的 inset 恒为 0，所以量到的是 `max(env(...), 47px)` 这条**下限**
 *   · 内页用**本机塞一个会话**的办法进（不起后端）：数据一律取不到，那正是最糟的一屏 ——
 *     要验的是布局，不是数据
 *
 * 它只回答一件事：原生壳那条 CSS 分支接上之后，首屏的字与可点控件有没有被推到安全区以下。
 *
 * 用法：node scripts/verify-ios-shell.mjs      退出码即结论
 */
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { requireChrome } from './helpers/chrome.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = requireChrome();

/** iPhone 15 Pro 的 CSS 像素与安全区（灵动岛 59pt / 底部手势条 34pt）。 */
const DEVICE = { width: 393, height: 852, top: 59, bottom: 34 };
/** index.html 写死的下限：没有真实 inset 时也要留 47。 */
const FLOOR = 47;

let pass = 0; let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const port = await new Promise((res, rej) => {
  const s = net.createServer(); s.on('error', rej);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});

const vite = spawn(process.execPath,
  ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
let viteOut = '';
vite.stdout.on('data', c => { viteOut += c.toString(); });
vite.stderr.on('data', c => { viteOut += c.toString(); });
for (let i = 0; i < 60 && !viteOut.includes('ready in'); i++) await sleep(500);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', `--force-device-scale-factor=3`],
});

try {
  for (const native of [true, false]) {
    const label = native ? '原生壳' : '普通浏览器';
    const page = await browser.newPage();
    await page.setViewport({ width: DEVICE.width, height: DEVICE.height, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

    /* 关键：存根要在**页面脚本之前**注入 —— native-shell 是内联脚本在解析时加的。
       无头 Chrome 的 env(safe-area-inset-*) 恒为 0，所以这里量到的正是
       `max(env(...), 47px)` 这条**下限**是否生效 —— 真机上的真实 inset 更大，
       那部分只能等真机验收。 */
    await page.evaluateOnNewDocument((isNative) => {
      if (isNative) {
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
      }
    }, native);

    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle2' });
    await sleep(800);

    /* --safe-top 的计算值是**未解析的 token**（`max(0px, 47px)`），直接 parseFloat 会得 0。
       量一个真正用了它的探针元素的 padding，拿解析后的像素。 */
    const shell = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;top:0;left:0;width:1px;padding-top:var(--safe-top);visibility:hidden';
      document.body.appendChild(probe);
      const resolved = Math.round(parseFloat(getComputedStyle(probe).paddingTop) || 0);
      probe.remove();
      return {
        hasClass: document.documentElement.classList.contains('native-shell'),
        safeTop: getComputedStyle(document.documentElement).getPropertyValue('--safe-top').trim(),
        safeTopPx: resolved,
      };
    });
    check(`${label}：native-shell 类${native ? '加上了' : '没有被加'}`, shell.hasClass === native,
      `class=${shell.hasClass} --safe-top=${shell.safeTop || '(空)'}`);

    if (native) {
      check('原生壳：--safe-top 解析后不低于 47px 下限', shell.safeTopPx >= FLOOR,
        `${shell.safeTopPx}px（声明值 ${shell.safeTop}）`);

      /** 量这一屏最靠上的「要读的字 / 要点的控件」。装饰图允许延伸到安全区里。 */
      const topMostOn = () => page.evaluate((floor) => {
        const visible = el => {
          const r = el.getBoundingClientRect();
          return r.width > 8 && r.height > 8 && r.top >= 0
            && getComputedStyle(el).visibility !== 'hidden' && el.offsetParent !== null;
        };
        const hasOwnText = el => [...el.childNodes]
          .some(n => n.nodeType === 3 && n.textContent.trim().length > 0);
        const items = [...document.querySelectorAll('button, a, input, h1, h2, h3, p, span')]
          .filter(el => visible(el) && (el.matches('button, a, input') || hasOwnText(el)))
          .map(el => ({
            top: Math.round(el.getBoundingClientRect().top),
            text: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 24),
          }));
        if (!items.length) return null;
        const worst = items.reduce((a, b) => (b.top < a.top ? b : a));
        return { ...worst, floor, count: items.length };
      }, FLOOR);

      /* 顶部内容有没有被推下去。
         **装饰性图片可以延伸到安全区里**（很多设计就是让大图铺到刘海下面），
         不许进去的是**要读的字**和**要点的控件** —— 被灵动岛压住就真的读不到、点不到。 */
      const topMost = await topMostOn();
      check('原生壳 · 首屏：文字与可点控件不进灵动岛区域', !!topMost && topMost.top >= FLOOR,
        topMost ? `最高 ${topMost.top}px（下限 ${FLOOR}，共量 ${topMost.count} 个）：「${topMost.text}」` : '页面里没量到可读内容');

      /* 底部安全区：手势条上面不该压着可点的东西。 */
      const bottom = await page.evaluate(() => {
        const vh = window.innerHeight;
        const els = [...document.querySelectorAll('button, a')]
          .map(el => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ el, r }) => r.height > 8 && r.bottom > vh - 34 && r.top < vh && el.offsetParent !== null);
        return els.map(({ el, r }) => ({
          text: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 20),
          bottom: Math.round(r.bottom), vh: Math.round(vh),
        })).slice(0, 4);
      });
      check('原生壳：底部手势条区域没有压着可点控件', bottom.length === 0,
        bottom.length ? bottom.map(b => `「${b.text}」bottom=${b.bottom}/${b.vh}`).join('，') : '');

      /* 横向不该出现滚动条：iPhone 宽度下任何一处溢出都会变成整页可横滑。 */
      const overflowOn = () => page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      }));
      const overflow = await overflowOn();
      check('原生壳 · 首屏：iPhone 宽度下没有横向溢出', overflow.scrollW <= overflow.clientW + 1,
        `scrollWidth=${overflow.scrollW} clientWidth=${overflow.clientW}`);

      /* ── 内页（C-022）────────────────────────────────────────────────
         首屏是营销页，真正带 pt-safe-top 头部的是登录之后的内页。
         这里**只在本机塞一个会话**（不起后端）：数据一律取不到，正是最糟的一屏，
         而要验的是布局。用户与令牌都是明写的占位值，不碰任何真实身份。 */
      await page.evaluate(() => {
        const user = { id: 'ios-shell-probe', name: 'iOS 布局探针', email: 'probe@example.test', role: 'student' };
        /* 占位 token 必须**解得出 exp**：解不出时客户端会走刷新，而 AUTH-M7 之后
           刷新一律清空本机会话（services/authService.ts 的 performRefresh），
           页面就又退回登录页了。签名是假的，这里也不连任何服务端 —— 只为让客户端
           认为「会话还没过期」。 */
        const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const exp = Math.floor(Date.now() / 1000) + 3600;
        const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id, exp })}.placeholder-signature`;
        localStorage.setItem('amas_access_token', JSON.stringify(token));
        localStorage.removeItem('amas_refresh_token');
        localStorage.setItem('amas_user', JSON.stringify(user));
        localStorage.setItem('amas_current_user', JSON.stringify({ ...user, avatar: '' }));
        localStorage.setItem('amas_lang', 'zh-CN');
      });
      await page.reload({ waitUntil: 'networkidle2' });
      await sleep(1200);

      /* 冷启动先停在启动页（只有一颗「我在这里，请差遣我」）—— 点掉它才进主界面。 */
      const passedSplash = await page.evaluate(() => {
        const cta = [...document.querySelectorAll('button')]
          .find(b => /差遣我|进入|开始/.test(b.innerText || ''));
        if (cta) { cta.click(); return true; }
        return false;
      });
      await sleep(1500);
      check('原生壳 · 内页：越过启动页', passedSplash);

      const inApp = await page.evaluate(() => {
        const vh = window.innerHeight;
        const bottom = [...document.querySelectorAll('button, a')]
          .filter(e => { const r = e.getBoundingClientRect(); return r.bottom > vh - 120 && r.width > 20; });
        return { ok: bottom.length >= 3, labels: bottom.map(e => (e.innerText || '').trim().slice(0, 6)).slice(0, 6) };
      });
      check('原生壳 · 内页：塞入会话后进到主界面', inApp.ok, `底部控件：${inApp.labels.join(' / ') || '（无）'}`);

      /** 按底部标签的可见文字切换。切不到就如实报，不跳过。 */
      const goTab = async (label) => page.evaluate((t) => {
        const els = [...document.querySelectorAll('button, a, [role="button"]')];
        const hit = els.find(e => (e.innerText || '').replace(/\s+/g, '') === t);
        if (hit) { hit.click(); return true; }
        return false;
      }, label);

      for (const tab of ['首页', '课程', '校友圈', '我的']) {
        const switched = await goTab(tab);
        if (!switched) { check(`原生壳 · 内页「${tab}」：切得过去`, false, '底部没找到这个标签'); continue; }
        await sleep(900);
        const t = await topMostOn();
        check(`原生壳 · 内页「${tab}」：文字与可点控件不进灵动岛区域`, !!t && t.top >= FLOOR,
          t ? `最高 ${t.top}px（下限 ${FLOOR}，共量 ${t.count} 个）：「${t.text}」` : '这一屏没量到可读内容');
        const o = await overflowOn();
        check(`原生壳 · 内页「${tab}」：没有横向溢出`, o.scrollW <= o.clientW + 1,
          `scrollWidth=${o.scrollW} clientWidth=${o.clientW}`);
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
  vite.kill('SIGTERM');
}

console.log(`\n${pass}/${pass + fail} PASS`);
process.exit(fail ? 1 : 0);
