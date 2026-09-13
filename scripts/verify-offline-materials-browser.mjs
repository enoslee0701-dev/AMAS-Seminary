/**
 * 讲义离线留存 —— **真实 Chrome 里的集成验证**（vitest 那两份是组件/存储层）。
 *
 *   node scripts/verify-offline-materials-browser.mjs
 *
 * ## 为什么还要这一份
 *
 * happy-dom + fake-indexeddb 验得了逻辑，验不了这几件事：
 *
 * ```
 * 真正的刷新   页面整个重新加载之后，本机那份还在不在、列不列得出来
 * 真正的 IDB   Chrome 自己的 IndexedDB（结构化克隆、事务、跨页面持久化）
 * 真正的字节   「离线打开」交给 URL.createObjectURL 的 Blob，逐字节是不是原件
 * 真正的身份   换一个账号重新加载，看得见看不见
 * ```
 *
 * ## 怎么跑的
 *
 * 用仓库现有的 vite + puppeteer-core + 本机 Chrome（**不装任何依赖**）。
 * 页面是一个隔离的挂载点（`.tmp-offline-harness/`，跑完即删），里面挂的是
 * **真实的 `CourseDetailView`**，身份设置时机也照 `App.tsx` 那样用 useLayoutEffect。
 * 网络只换掉 `window.fetch` —— `coursesService` / `fetchAuthed` 的真实代码照跑。
 *
 * 讲义是几十字节的**合成假 PDF**；不连后端、不碰真实账号、不下载任何真实版权材料。
 *
 * 手机（Android / iOS 真机）NOT_RUN —— 这份只证明桌面 Chrome。
 */
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HARNESS = path.join(ROOT, '.tmp-offline-harness');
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
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ── 隔离挂载点 ─────────────────────────────────────────────────────── */
mkdirSync(HARNESS, { recursive: true });
writeFileSync(path.join(HARNESS, 'index.html'), `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>offline materials harness</title></head>
<body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>
`);
writeFileSync(path.join(HARNESS, 'main.tsx'), `
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import CourseDetailView from '../components/CourseDetailView';
import { setScopedIdentity } from '../services/scopedLocalStore';

/** 合成讲义：几十字节的假 PDF。不下载任何真实版权材料。 */
const SYNTH = new TextEncoder().encode('%PDF-1.4\\n合成讲义 · 离线验证专用\\n%%EOF\\n');
const BIG = 60 * 1024 * 1024;                       // 超过 50MB 软上限
(window as any).__synth = Array.from(SYNTH);

const q = new URLSearchParams(location.search);
const mode = q.get('mode') || 'ok';                  // ok | quota | forbidden
const user = q.get('user') || 'userA';
const late = q.get('late') === '1';                  // 身份晚到（模拟会话恢复）

const FILE = {
  id: 'f1', courseId: 'c_sys_theo', filename: '第一讲.pdf',
  mime: 'application/pdf', sizeBytes: SYNTH.byteLength, uploadedAt: 1, url: '',
};
/** 第二份：quota 模式下服务端给 60MB，用来撞软上限 —— 撞上之后第一份必须毫发无损。 */
const BIG_FILE = {
  id: 'f2', courseId: 'c_sys_theo', filename: '大讲义.pdf',
  mime: 'application/pdf', sizeBytes: BIG, uploadedAt: 1, url: '',
};

/* 只换网络：coursesService / fetchAuthed 的真实代码照跑。 */
window.fetch = (async (input: any) => {
  const url = String(input?.url || input);
  if (/\\/files$/.test(url)) {
    const list = mode === 'quota' ? [FILE, BIG_FILE] : [FILE];
    return new Response(JSON.stringify(list), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (/\\/files\\//.test(url)) {
    if (mode === 'forbidden') return new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } });
    const big = /\\/f2$/.test(url);
    const body = big ? new Uint8Array(BIG) : SYNTH;
    return new Response(body, { status: 200, headers: { 'content-type': 'application/pdf' } });
  }
  return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

const course = {
  id: 'c_sys_theo', title: '系统神学', instructor: '陈老师', category: '系统神学',
  progress: 0, totalLessons: 3, completedLessons: 0, thumbnail: '',
} as any;

function Harness() {
  const [uid, setUid] = useState<string | null>(late ? null : user);
  /* 身份设置时机跟 App.tsx 一致：useLayoutEffect，子视图挂载之前。 */
  useLayoutEffect(() => { setScopedIdentity(uid); }, [uid]);
  useEffect(() => {
    if (!late) return;
    const t = setTimeout(() => setUid(user), 700);   // 会话恢复晚到 0.7s
    return () => clearTimeout(t);
  }, []);
  return React.createElement(CourseDetailView, {
    course, onUpdateCourse: () => {}, onBack: () => {},
    userRole: 'student', currentUserId: uid ?? undefined,
  } as any);
}

createRoot(document.getElementById('root')!).render(React.createElement(Harness));
`);

/* ── vite ──────────────────────────────────────────────────────────── */
const port = await new Promise((res, rej) => {
  const s = net.createServer(); s.on('error', rej);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const vite = spawn(process.execPath,
  ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, VITE_API_BASE_URL: `http://127.0.0.1:${port}/stub-api` } });
let viteOut = '';
vite.stdout.on('data', c => { viteOut += c.toString(); });
vite.stderr.on('data', c => { viteOut += c.toString(); });
for (let i = 0; i < 60 && !viteOut.includes('ready in'); i++) await sleep(500);
const base = `http://127.0.0.1:${port}/.tmp-offline-harness/index.html`;

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
let fatal = null;
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  await page.setViewport({ width: 420, height: 900 });

  /** 打开一次页面（= 真实刷新），进「学习资料」页签。 */
  const open = async (query) => {
    await page.goto(`${base}${query}`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      window.__opened = [];
      const real = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => {
        b.arrayBuffer().then(ab => window.__opened.push(Array.from(new Uint8Array(ab))));
        return real(b);
      };
      window.open = () => ({});                       // 不真的弹窗
    });
    for (let i = 0; i < 40; i++) {
      const ok = await page.evaluate(() => [...document.querySelectorAll('button')]
        .some(b => (b.innerText || '').trim() === '学习资料'));
      if (ok) break;
      await sleep(250);
    }
    await page.evaluate(() => [...document.querySelectorAll('button')]
      .find(b => (b.innerText || '').trim() === '学习资料')?.click());
    await sleep(300);
  };
  const clickText = (re) => page.evaluate(new Function('src', `
    const re = new RegExp(src);
    const b = [...document.querySelectorAll('button')].find(x => re.test((x.innerText || '').trim()));
    if (b) { b.click(); return true; } return false;
  `), re.source);
  /** 徽标数：文本正好是「已离线保存」的元素。 */
  const badges = () => page.evaluate(() => [...document.querySelectorAll('span')]
    .filter(s => (s.textContent || '').trim() === '已离线保存').length);
  const waitBadges = async (want, tries = 40) => {
    for (let i = 0; i < tries; i++) { if (await badges() === want) return want; await sleep(250); }
    return badges();
  };
  const notes = () => page.evaluate(() => [...document.querySelectorAll('[role="status"]')]
    .map(n => n.textContent || '').join(' | '));
  const waitNote = async (re, tries = 40) => {
    for (let i = 0; i < tries; i++) { const t = await notes(); if (re.test(t)) return t; await sleep(250); }
    return notes();
  };
  const openedBytes = () => page.evaluate(() => (window.__opened || [])[0] || null);
  const synth = () => page.evaluate(() => window.__synth);

  /* ---------- 1. 显式保存 ---------- */
  console.log('\n-- 1. 显式保存（真实 Chrome + 真实 IndexedDB） --');
  await open('?user=userA');
  check('页面里有「离线保存到这台设备」', await clickText(/离线保存到这台设备/));
  check('落盘成功才出现「已离线保存」', await waitBadges(1) === 1);

  /* ---------- 2. 刷新 / 离线重开 ---------- */
  console.log('\n-- 2. 刷新之后还在，打开是同一份字节 --');
  await open('?user=userA&mode=forbidden');   // 重开时网络取不到字节：只能靠本机那份
  const afterReload = await waitBadges(1);
  check('刷新后仍然列得出「已离线保存」', afterReload === 1, `badges=${afterReload}`);
  check('刷新后有「离线打开」', await clickText(/离线打开/));
  await sleep(400);
  const bytes = await openedBytes();
  const want = await synth();
  check('打开的是当初那份字节（逐字节相同）',
    Array.isArray(bytes) && JSON.stringify(bytes) === JSON.stringify(want),
    bytes ? `len=${bytes.length} want=${want.length}` : '没拿到打开的内容');

  /* ---------- 3. 换身份 ---------- */
  console.log('\n-- 3. 换一个账号重新加载 --');
  await open('?user=userB&mode=forbidden');
  await sleep(800);
  const bBadges = await badges();
  check('乙看不到甲存的讲义', bBadges === 0, `badges=${bBadges}`);
  const bOpen = await page.evaluate(() => [...document.querySelectorAll('button')]
    .some(x => /离线打开/.test(x.innerText || '')));
  check('乙也没有「离线打开」入口', !bOpen);

  /* ---------- 4. 保存失败：旧副本必须原样还在 ---------- */
  console.log('\n-- 4. 第二份太大存不下：第一份必须毫发无损 --');
  await open('?user=userA&mode=quota');
  const hadBadge = await waitBadges(1);
  check('进来时甲存的第一份还在', hadBadge === 1, `badges=${hadBadge}`);
  /* 这一屏有两份：第一份已保存（显示「离线打开 / 删除」），第二份是 60MB 的新文件。
     点第二份那一行的「离线保存到这台设备」—— 必须被拒。 */
  check('第二份上有「离线保存到这台设备」', await clickText(/离线保存到这台设备/));
  const quotaNote = await waitNote(/空间满了/);
  check('空间不够时如实说明', /空间满了/.test(quotaNote), quotaNote.slice(0, 60));
  const afterQuota = await badges();
  check('失败之后徽标数没变（第一份还在、第二份没挂）', afterQuota === 1, `badges=${afterQuota}`);
  await page.evaluate(() => { window.__opened = []; });
  check('第一份仍然打得开', await clickText(/离线打开/));
  await sleep(400);
  const keptBytes = await openedBytes();
  check('第一份逐字节还是原件（保存失败没动它）',
    Array.isArray(keptBytes) && JSON.stringify(keptBytes) === JSON.stringify(want),
    keptBytes ? `len=${keptBytes.length}` : '没拿到内容');

  /* 删除仍然只有显式入口这一条路。 */
  await page.evaluate(() => [...document.querySelectorAll('button')]
    .find(x => /删除离线文件/.test(x.innerText || ''))?.click());
  check('点了「删除离线文件」才删', await waitBadges(0) === 0);

  /* ---------- 5. 身份晚到（会话恢复） ---------- */
  console.log('\n-- 5. 身份晚 0.7 秒才到（会话恢复）--');
  await open('?user=userA&mode=ok');
  check('先把甲那份重新存好', await clickText(/离线保存到这台设备/) && await waitBadges(1) === 1);
  await open('?user=userA&mode=forbidden&late=1');
  const lateBadges = await waitBadges(1);
  check('身份晚到之后，本机那份仍然列得出来', lateBadges === 1, `badges=${lateBadges}`);

  check('页面没有报错', errors.length === 0, errors.slice(0, 2).join(' / '));
} catch (err) {
  fatal = err;
} finally {
  await browser.close().catch(() => {});
  vite.kill('SIGTERM');
  rmSync(HARNESS, { recursive: true, force: true });
}
if (fatal) { console.error('\n运行中断：', fatal); process.exit(1); }
console.log(`\n[verify-offline-materials-browser] PASS ${pass} · FAIL ${fail}（手机真机 NOT_RUN）`);
process.exit(fail === 0 ? 0 : 1);
