#!/usr/bin/env node
/**
 * iOS 模拟器构建 + 冒烟（C-023）。
 *
 * 2026-09-16 装上 Xcode 27 之后，这个仓库第一次真正编出 iOS App。把那串命令固化下来，
 * 免得下次又靠手敲，也让「产物里到底有什么」有个可复核的断言：
 *
 * ```
 * 1. npm run build            web 产物
 * 2. npx cap sync ios         拷 web 资源 + 按 node_modules 重写 Package.swift
 * 3. xcodebuild ... build     模拟器构建（不签名）
 * 4. 查产物                    scheme 注册、插件类、web 资源
 * 5. 有运行时就装进模拟器跑起来并截图；没有就如实跳过（不是 PASS）
 * ```
 *
 * 前置（都要人做一次，脚本只检测并说清楚）：
 *   · 完整 Xcode（不是 Command Line Tools）
 *   · `sudo xcodebuild -license accept`
 *   · 模拟器运行时：`xcodebuild -downloadPlatform iOS`（约 8 GB）
 *
 * 用法：node scripts/verify-ios-simulator.mjs
 * 退出码：0 全过；1 有失败；2 前置不满足（没 Xcode / 没许可）
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const XCODE = '/Applications/Xcode.app/Contents/Developer';
const APP = 'ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app';
/** 与 services/recoveryDeepLink.ts 的 RECOVERY_SCHEME 一致（那边是单一事实源）。 */
const SCHEME = 'amas-seminary';
/** cap sync 会把这三个写进 bundle 的 capacitor.config.json。 */
const PLUGINS = ['AppPlugin', 'PushNotificationsPlugin', 'StatusBarPlugin'];

let pass = 0; let fail = 0; let skipped = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
};
const skip = (name, why) => { skipped++; console.log(`  SKIP  ${name} — ${why}`); };

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, {
  cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, DEVELOPER_DIR: XCODE }, ...opts,
});

// ── 前置 ────────────────────────────────────────────────────────────
if (!fs.existsSync(`${XCODE}/usr/bin/xcodebuild`)) {
  console.error('缺少完整 Xcode（只有 Command Line Tools 时 xcodebuild / simctl 都不可用）。');
  console.error('装好 Xcode 后再跑；本机验证的另一半见 npm run verify:ios-shell。');
  process.exit(2);
}
const ver = run('xcodebuild', ['-version']);
if (ver.status !== 0 || /license/i.test(ver.stdout + ver.stderr)) {
  console.error('Xcode 许可未接受：请先执行 sudo xcodebuild -license accept');
  process.exit(2);
}
console.log(`== ${ver.stdout.split('\n')[0]} ==`);

// ── 1-2. web 产物与 cap sync ────────────────────────────────────────
const build = run('npm', ['run', 'build']);
check('web 产物构建成功', build.status === 0, build.status === 0 ? '' : build.stdout.slice(-400));
const sync = run('npx', ['cap', 'sync', 'ios']);
check('cap sync ios 成功', sync.status === 0, (sync.stdout.match(/Found \d+ Capacitor plugins for ios/) ?? [''])[0]);
check('cap sync 不再报版本不齐', !/version doesn't match/.test(sync.stdout + sync.stderr),
  (sync.stdout.match(/@capacitor\/\S+ version doesn't match \S+/) ?? [''])[0]);

// ── 3. 模拟器构建 ───────────────────────────────────────────────────
const t0 = Date.now();
const xb = run('xcodebuild', [
  '-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug',
  '-destination', 'generic/platform=iOS Simulator',
  '-derivedDataPath', 'ios/DerivedData', 'CODE_SIGNING_ALLOWED=NO', 'build',
]);
const built = /\*\* BUILD SUCCEEDED \*\*/.test(xb.stdout);
check('模拟器构建（不签名）', xb.status === 0 && built, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
if (!built) {
  const errs = (xb.stdout + xb.stderr).split('\n').filter(l => /error:/i.test(l)).slice(0, 8);
  errs.forEach(l => console.error(`    ${l.trim()}`));
}

// ── 4. 产物内容 ─────────────────────────────────────────────────────
const appDir = path.join(ROOT, APP);
if (fs.existsSync(appDir)) {
  const plist = run('plutil', ['-extract', 'CFBundleURLTypes', 'xml1', '-o', '-', path.join(appDir, 'Info.plist')]);
  check('产物注册了 recovery scheme', plist.stdout.includes(`<string>${SCHEME}</string>`), SCHEME);

  const cfg = JSON.parse(fs.readFileSync(path.join(appDir, 'capacitor.config.json'), 'utf8'));
  const missing = PLUGINS.filter(p => !(cfg.packageClassList ?? []).includes(p));
  check('产物登记了全部原生插件', missing.length === 0,
    missing.length ? `缺 ${missing.join(', ')}` : (cfg.packageClassList ?? []).join(' / '));

  /* 登记了还不够 —— 类要真的在二进制里。AppPlugin 缺失时深链是静默失效的。 */
  const bin = path.join(appDir, 'App.debug.dylib');
  const strings = fs.existsSync(bin) ? run('strings', [bin]).stdout : '';
  const notLinked = PLUGINS.filter(p => !strings.includes(p));
  check('插件类真的链接进了二进制', strings.length > 0 && notLinked.length === 0,
    notLinked.length ? `二进制里找不到 ${notLinked.join(', ')}` : '');

  check('web 资源已拷进 bundle', fs.existsSync(path.join(appDir, 'public', 'index.html')));
} else {
  check('产物存在', false, `${APP} 不存在`);
}

// ── 5. 装进模拟器跑一下（需要运行时）────────────────────────────────
const runtimes = run('xcrun', ['simctl', 'list', 'runtimes']).stdout;
const hasIOSRuntime = /iOS \d+\.\d+/.test(runtimes);
if (!hasIOSRuntime) {
  skip('装进模拟器并启动', '本机没有 iOS 模拟器运行时（xcodebuild -downloadPlatform iOS，约 8 GB）');
} else {
  const devicesJson = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', 'available', '--json']).stdout);
  const device = Object.values(devicesJson.devices).flat().find(d => /iPhone/.test(d.name));
  if (!device) {
    skip('装进模拟器并启动', '有运行时但没有可用的 iPhone 设备');
  } else {
    run('xcrun', ['simctl', 'boot', device.udid]);           // 已启动时返回非 0，无所谓
    run('xcrun', ['simctl', 'bootstatus', device.udid, '-b']);
    const install = run('xcrun', ['simctl', 'install', device.udid, appDir]);
    check(`装进模拟器（${device.name}）`, install.status === 0, install.stderr.trim().slice(0, 200));
    const launch = run('xcrun', ['simctl', 'launch', device.udid, 'com.amas.seminary']);
    check('启动 App', launch.status === 0, launch.stdout.trim() || launch.stderr.trim().slice(0, 200));

    /* 冷启动到首屏要一点时间；截图留证。 */
    execFileSync('/bin/sleep', ['6']);

    /* ★ 启动返回 pid ≠ 真的在前台：iOS 26+ SDK 下未采用 UIScene 生命周期的 App 会被
       系统立刻 SIGTRAP 掉，`simctl launch` 照样返回 pid，屏幕上却是桌面。
       只看截图大小会误判成 PASS（实测踩过），所以先确认进程还活着。 */
    const alive = run('xcrun', ['simctl', 'spawn', device.udid, 'launchctl', 'list'])
      .stdout.includes('com.amas.seminary');
    check('启动之后进程仍在前台存活（不是启动即退）', alive,
      alive ? '' : '进程已退出 —— 看 ~/Library/Logs/DiagnosticReports/App-*.ips');

    const shot = path.join(ROOT, '.tmp-shots', 'ios', `${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    const cap = run('xcrun', ['simctl', 'io', device.udid, 'screenshot', shot]);
    check('截到一张首屏', cap.status === 0 && fs.existsSync(shot) && fs.statSync(shot).size > 10_000,
      fs.existsSync(shot) ? `${path.relative(ROOT, shot)}（${Math.round(fs.statSync(shot).size / 1024)} KB）` : '');
  }
}

console.log(`\n${pass}/${pass + fail} PASS${skipped ? `，${skipped} 项跳过` : ''}`);
process.exit(fail ? 1 : 0);
