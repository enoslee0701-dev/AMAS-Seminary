import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

/**
 * 浏览器验证脚本的 Chrome 探测 —— T-005 的回归测试。
 *
 * ## 修的是什么
 *
 * `npm run verify:ui-flows` 十三条在这台 Mac 上全挂在同一句「找不到 Chrome」，
 * 而机器上**装着** Chrome。原因是脚本里写死的候选只有 Windows 两条
 * （另一批是 Windows + Linux），没有 macOS：
 *
 * ```js
 * const CHROME = process.env.CHROME_PATH
 *   || ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ...].find(existsSync);
 * if (!CHROME) { console.error('找不到 Chrome'); process.exit(1); }
 * ```
 *
 * 修法是把探测收进 `scripts/helpers/chrome.mjs`（按平台给候选、CHROME_PATH 优先）。
 *
 * ## 这条测试钉住两件事
 *
 * 1. helper 自己的行为（CHROME_PATH 优先、当前平台有候选）
 * 2. **别再写第十九个只认 Windows 的探测** —— 凡是会 `puppeteer.launch` 的
 *    verify 脚本，要么用 helper，要么自己的候选里同时含 Windows 与 macOS 路径
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPTS = path.join(ROOT, 'scripts');

const helper = await import('../../scripts/helpers/chrome.mjs') as {
  findChrome: () => string | null;
  chromeCandidates: () => string[];
};

const savedEnv = process.env.CHROME_PATH;
afterEach(() => {
  if (savedEnv === undefined) delete process.env.CHROME_PATH;
  else process.env.CHROME_PATH = savedEnv;
});

describe('Chrome 探测', () => {
  it('☐ CHROME_PATH 指向真实存在的文件时优先用它', () => {
    const tmp = path.join(os.tmpdir(), `csc-fake-chrome-${process.pid}`);
    fs.writeFileSync(tmp, '');
    try {
      process.env.CHROME_PATH = tmp;
      expect(helper.findChrome()).toBe(tmp);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  });

  it('☐ CHROME_PATH 指向不存在的路径时不当真，退回平台候选', () => {
    process.env.CHROME_PATH = path.join(os.tmpdir(), 'definitely-not-here-csc');
    const found = helper.findChrome();
    // 这台机器上装没装 Chrome 都可以；关键是**不会**把那个不存在的路径交出去
    expect(found).not.toBe(process.env.CHROME_PATH);
  });

  it('☐ 当前平台一定有候选，且都是绝对路径', () => {
    const list = helper.chromeCandidates();
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) expect(p === '' || path.isAbsolute(p) || /^[A-Za-z]:\\/.test(p)).toBe(true);
  });

  it('★ 没有任何 verify 脚本再写死「只认某一个平台」的 Chrome 路径', () => {
    const offenders: string[] = [];
    for (const name of fs.readdirSync(SCRIPTS)) {
      if (!name.startsWith('verify-') || !name.endsWith('.mjs')) continue;
      const src = fs.readFileSync(path.join(SCRIPTS, name), 'utf8');
      if (!src.includes('puppeteer')) continue;            // 不开浏览器的不管
      if (src.includes("helpers/chrome.mjs")) continue;     // 用了共用探测
      const win = src.includes('Program Files');
      const mac = src.includes('Google Chrome.app');
      // 自己写候选可以，但不能只认一个平台（正是 T-005 那个毛病）
      if (win !== mac) offenders.push(name);
    }
    expect(offenders, `这些脚本的 Chrome 候选只认单一平台：${offenders.join(', ')}`).toEqual([]);
  });
});
