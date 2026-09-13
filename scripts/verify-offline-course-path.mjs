/**
 * 完整 App 的离线路径：**从首页走到课程，打开已经存在本机的讲义**。
 *
 *   node scripts/verify-offline-course-path.mjs
 *
 * ## 跟另外两份的分工
 *
 * ```
 * vitest 那两份            组件 + 存储层（happy-dom / fake-indexeddb）
 * verify-offline-materials-browser.mjs   真实 Chrome，但只挂 CourseDetailView 一个组件
 * 这一份                   **整个 App**：真实路由、真实启动、真实底部导航，
 *                          断掉数据网之后重新加载，再从首页一路走到讲义
 * ```
 *
 * ## 隔离与合成
 *
 * 独立的 Chrome profile（临时目录，跑完即删）、本机 mock 登录记录、
 * `fetch` 全程替身（合成课件字节，几十字节的假 PDF）。
 * 不连真实后端、不碰真实账号、不下载任何真实版权材料、不安装任何依赖。
 *
 * ## 两种「离线」要分清
 *
 * ```
 * 数据面离线   应用资源已经在手上（浏览器缓存 / 原生外壳里的本地包），
 *              只是所有 /api 请求失败 —— 这是这份脚本验的那一种
 * 冷启动离线   连应用资源本身都取不到。本仓**没有 service worker**，
 *              浏览器里这种情况打不开 App。脚本最后一段把它实测出来并如实记录，
 *              那是可支持边界的**具体缺口**，不是本包能靠前端代码补上的
 * ```
 *
 * 手机（Android / iOS 真机，Capacitor 原生外壳里资源来自本地包）NOT_RUN。
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH
  || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium-browser'].find(p => existsSync(p));
if (!CHROME) { console.error('找不到 Chrome —— 这份验证 NOT_RUN'); process.exit(2); }

let pass = 0; let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
};
const note = (msg) => console.log(`  NOTE  ${msg}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const port = await new Promise((res, rej) => {
  const s = net.createServer(); s.on('error', rej);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const vite = spawn(process.execPath,
  ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VITE_API_BASE_URL: `http://127.0.0.1:${port}/stub-api` } });
let viteOut = '';
vite.stdout.on('data', c => { viteOut += c.toString(); });
vite.stderr.on('data', c => { viteOut += c.toString(); });
for (let i = 0; i < 60 && !viteOut.includes('ready in'); i++) await sleep(500);
const base = `http://127.0.0.1:${port}/`;

/** 独立 profile：不碰本机 Chrome 的任何既有数据。 */
const profile = mkdtempSync(path.join(os.tmpdir(), 'amas-offline-profile-'));
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new', userDataDir: profile, args: ['--no-sandbox'],
});
let fatal = null;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e).slice(0, 160)));

  /*
   * **隔离到底**：只放行本机与 data/blob/about，其余一律 abort。
   * 监督复跑时加的就是这一条 —— 验收环境不许偷偷连外网把结果凑绿。
   * 被挡掉的外部资源记下来，报告里要如实列（index.html 现在挂着
   * cdn.tailwindcss.com 与 fonts.googleapis.com）。
   */
  const blockedExternal = new Set();
  await page.setRequestInterception(true);
  page.on('request', req => {
    const u = req.url();
    if (/^(data|blob|about):/.test(u) || /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(u)) {
      req.continue().catch(() => {});
      return;
    }
    try { blockedExternal.add(new URL(u).origin); } catch { blockedExternal.add(u.slice(0, 40)); }
    req.abort().catch(() => {});
  });

  /* 应用脚本跑之前就装好：本机 mock 登录 + 网络替身 + 打开动作的探针。 */
  await page.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem('amas_current_user', JSON.stringify({
        id: 'offline-local', name: '离线验证', email: 'offline@example.com', role: 'student',
      }));
      localStorage.setItem('amas_offline_notice_dismissed', '1');
    } catch { /* 无存储也继续 */ }

    /** 合成讲义：几十字节的假 PDF。不下载任何真实版权材料。 */
    const SYNTH = new TextEncoder().encode('%PDF-1.4\n合成讲义 · 完整 App 离线路径\n%%EOF\n');
    window.__synth = Array.from(SYNTH);
    window.__opened = [];
    const realCreate = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b) => {
      try { b.arrayBuffer().then(ab => window.__opened.push(Array.from(new Uint8Array(ab)))); } catch { /* ignore */ }
      return realCreate(b);
    };
    window.open = () => ({});

    const FILE = {
      id: 'f1', courseId: 'c_matthew', filename: '第一讲.pdf',
      mime: 'application/pdf', sizeBytes: SYNTH.byteLength, uploadedAt: 1, url: '',
    };
    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = String(input && input.url ? input.url : input);
      /* 应用自己的资源（vite 模块、图片…）照常走；只有 /api 被替身接管。 */
      if (!/\/stub-api\//.test(url)) return realFetch(input, init);
      const off = (() => { try { return localStorage.getItem('__net') === 'off'; } catch { return false; } })();
      if (off) throw new TypeError('Failed to fetch');          // 数据面断网
      if (/\/files$/.test(url)) {
        return new Response(JSON.stringify([FILE]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (/\/files\//.test(url)) {
        return new Response(SYNTH, { status: 200, headers: { 'content-type': 'application/pdf' } });
      }
      return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
    };
  });

  /*
   * 底部导航**按 class 找，不按算出来的位置找**。
   *
   * 监督加上「只放行本机」的拦截之后第一个失败就是这么来的：
   * `cdn.tailwindcss.com` 被挡 → 一条工具类 CSS 都没有 → 那个容器算出来是
   * `position: static`，原来靠「fixed + 贴底 + 够宽」的找法自然找不到；
   * 更糟的是它会退回整篇文档，点到第一个「文字以『课程』结尾」的按钮 ——
   * 实测点进了**课程试听**页（DIAG 里那屏「免费试听，从这里开始」）。
   *
   * 这是**探针的毛病，不是产品入口的毛病**：DOM 里导航一直都在，class 也在。
   * 所以改成按 class 定位、按钮文字**精确相等**再点。
   */
  const NAV_SEL = 'div[class*="fixed"][class*="bottom-0"]';
  const waitForApp = async (max = 60) => {
    for (let i = 0; i < max; i++) {
      if (await page.evaluate((sel) => {
        const bar = document.querySelector(sel);
        return Boolean(bar) && [...bar.querySelectorAll('button')]
          .some(b => (b.innerText || '').trim() === '课程');
      }, NAV_SEL)) return true;
      await sleep(500);
    }
    return false;
  };
  const tab = async (label) => {
    const clicked = await page.evaluate((l, sel) => {
      const bar = document.querySelector(sel);
      const pool = bar ? [...bar.querySelectorAll('button')] : [...document.querySelectorAll('button')];
      const b = pool.find(x => (x.innerText || '').trim() === l);   // 精确相等，不是 endsWith
      if (b) { b.click(); return true; }
      return false;
    }, label, NAV_SEL);
    await sleep(900);
    return clicked;
  };
  /** 等课程列表真的画出来（列表是异步渲染的，点完就断言会抓空）。 */
  const waitCourseRows = async (tries = 30) => {
    for (let i = 0; i < tries; i++) {
      const n = await page.evaluate(() => [...document.querySelectorAll('[role="button"]')]
        .filter(x => (x.getAttribute('aria-label') || '').startsWith('打开课程')).length);
      if (n > 0) return n;
      await sleep(300);
    }
    return 0;
  };
  const openCourse = async (title) => {
    return page.evaluate((t) => {
      const row = [...document.querySelectorAll('[role="button"]')]
        .find(x => (x.getAttribute('aria-label') || '') === `打开课程 ${t}`);
      if (!row) return false;
      row.click();
      return true;
    }, title);
  };
  const openMaterials = async () => {
    for (let i = 0; i < 20; i++) {
      const ok = await page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find(x => (x.innerText || '').trim() === '学习资料');
        if (b) { b.click(); return true; } return false;
      });
      if (ok) return true;
      await sleep(300);
    }
    return false;
  };
  const clickText = (re) => page.evaluate((src) => {
    const rx = new RegExp(src);
    const b = [...document.querySelectorAll('button')].find(x => rx.test((x.innerText || '').trim()));
    if (b) { b.click(); return true; } return false;
  }, re.source);
  const badges = () => page.evaluate(() => [...document.querySelectorAll('span')]
    .filter(s => (s.textContent || '').trim() === '已离线保存').length);
  const waitBadges = async (want, tries = 40) => {
    for (let i = 0; i < tries; i++) { if (await badges() === want) return want; await sleep(250); }
    return badges();
  };
  const setNet = (state) => page.evaluate((s) => localStorage.setItem('__net', s), state);

  /** 出问题时把**真实 DOM 状态**留下来，用来分清「探针没点到」还是「产品进不去」。 */
  const diagnose = async (tag) => {
    const info = await page.evaluate(() => {
      const navBox = document.querySelector('div[class*="fixed"][class*="bottom-0"]');
      const navLabels = navBox ? [...navBox.querySelectorAll('button')].map(b => (b.innerText || '').trim()) : null;
      const rows = [...document.querySelectorAll('[role="button"]')]
        .map(x => x.getAttribute('aria-label') || '').filter(l => l.startsWith('打开课程'));
      const styled = getComputedStyle(document.querySelector('div[class*="fixed"][class*="bottom-0"]') || document.body).position;
      return {
        hasNavBox: Boolean(navBox),
        navLabels,
        navPosition: styled,
        courseRows: rows.length,
        firstRows: rows.slice(0, 3),
        headings: [...document.querySelectorAll('h1,h2,h3')].map(h => (h.innerText || '').trim()).slice(0, 6),
        bodyHead: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 200),
      };
    });
    console.log(`  DIAG[${tag}] ${JSON.stringify(info)}`);
    try {
      const shot = path.join(process.env.AMAS_SHOT_DIR || os.tmpdir(), `offline-path-${tag}.png`);
      await page.screenshot({ path: shot });
      console.log(`  DIAG[${tag}] 截图：${shot}`);
    } catch (e) { console.log(`  DIAG[${tag}] 截图失败：${String(e).slice(0, 60)}`); }
    return info;
  };

  const COURSE = '马太福音';     // 内置目录里的第一门新约课（合成课件挂在它名下）

  /* ---------- 1. 有网：从首页走到课程，把讲义存到本机 ---------- */
  console.log('\n-- 1. 有网：首页 → 课程 → 马太福音 → 离线保存 --');
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  check('App 起得来', await waitForApp());
  check('点得到底部导航「首页」', await tab('首页'));
  check('点得到底部导航「课程」', await tab('课程'));
  const rows1 = await waitCourseRows();
  check('课程列表画出来了', rows1 > 0, `rows=${rows1}`);
  let opened1 = await openCourse(COURSE);
  if (!opened1) await diagnose('step1-course-list');
  check('课程列表里找得到并打开《马太福音》', opened1);
  await sleep(900);
  check('进得了「学习资料」', await openMaterials());
  check('有「离线保存到这台设备」', await clickText(/离线保存到这台设备/));
  check('落盘成功才出现「已离线保存」', await waitBadges(1) === 1);

  /* ---------- 2. 断掉数据面 + 真的刷新 ---------- */
  console.log('\n-- 2. 断掉数据面之后重新加载，再从首页走过去 --');
  await setNet('off');
  await page.reload({ waitUntil: 'domcontentloaded' });
  check('断网后 App 仍然起得来（应用资源已在手上）', await waitForApp());
  await tab('首页');
  await tab('课程');
  const rows2 = await waitCourseRows();
  check('断网后课程列表仍画得出来', rows2 > 0, `rows=${rows2}`);
  const opened2 = await openCourse(COURSE);
  if (!opened2) await diagnose('step2-course-list');
  check('断网后仍打得开《马太福音》', opened2);
  await sleep(900);
  check('断网后进得了「学习资料」', await openMaterials());
  const offlineBadges = await waitBadges(1);
  check('断网后「已离线保存」仍在', offlineBadges === 1, `badges=${offlineBadges}`);
  await page.evaluate(() => { window.__opened = []; });
  check('断网后点得到「离线打开」', await clickText(/离线打开/));
  await sleep(600);
  const opened = await page.evaluate(() => (window.__opened || [])[0] || null);
  const want = await page.evaluate(() => window.__synth);
  check('打开的是当初存下的那份字节（逐字节相同）',
    Array.isArray(opened) && JSON.stringify(opened) === JSON.stringify(want),
    opened ? `len=${opened.length}/${want.length}` : '没拿到打开的内容');

  /* ---------- 3. 真·冷启动离线：可支持边界在哪 ---------- */
  console.log('\n-- 3. 真·断网冷启动（连应用资源都取不到）--');
  await page.setOfflineMode(true);
  let shellLoaded = true;
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 8000 });
    shellLoaded = await waitForApp(6);
  } catch (e) {
    shellLoaded = false;
    note(`重新加载直接失败：${String(e).split('\n')[0].slice(0, 80)}`);
  }
  await page.setOfflineMode(false);
  if (shellLoaded) {
    note('应用资源居然拿得到（浏览器缓存兜住了）—— 这台机器上的表现，不代表所有环境');
  } else {
    note('应用资源取不到 → 浏览器里**打不开 App**。本仓没有 service worker，');
    note('所以「彻底断网的冷启动」目前只在原生外壳（资源来自本地包）里成立，而那条 NOT_RUN。');
    note('可支持边界：应用已加载 / 原生外壳已装 → 数据面断网时，课程与已存讲义照常可用。');
    note('但样式来自外部 CDN（index.html 挂着 cdn.tailwindcss.com 与 Google Fonts）：');
    note('隔离 / 断网环境下界面**没有样式**——功能路径在（本脚本全绿），观感是坏的。');
  }
  if (blockedExternal.size) {
    note(`被隔离挡掉的外部来源：${[...blockedExternal].join(' , ')}`);
  }
  check('页面没有报错', pageErrors.length === 0, pageErrors.slice(0, 2).join(' / '));
} catch (err) {
  fatal = err;
} finally {
  await browser.close().catch(() => {});
  vite.kill('SIGTERM');
  rmSync(profile, { recursive: true, force: true });
}
if (fatal) { console.error('\n运行中断：', fatal); process.exit(1); }
console.log(`\n[verify-offline-course-path] PASS ${pass} · FAIL ${fail}（手机真机 NOT_RUN）`);
process.exit(fail === 0 ? 0 : 1);
