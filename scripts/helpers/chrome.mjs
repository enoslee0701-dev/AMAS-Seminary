import { existsSync } from 'node:fs';

/**
 * 找一个能用的 Chrome / Chromium 可执行文件。
 *
 * ## 为什么要有这一层
 *
 * 这些浏览器验证脚本原来各自写死了**只有 Windows 的两个路径**：
 *
 * ```js
 * const CHROME = process.env.CHROME_PATH
 *   || ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
 *       `${process.env.LOCALAPPDATA || ''}\\Google\\Chrome\\Application\\chrome.exe`]
 *     .find(p => existsSync(p));
 * if (!CHROME) { console.error('找不到 Chrome'); process.exit(1); }
 * ```
 *
 * 项目搬到 Mac 之后，这一句在**装着 Chrome 的机器上**照样退出 1、只说一句
 * 「找不到 Chrome」——于是 `npm run verify:ui-flows` 十三条一条都跑不了，
 * 看起来像环境缺东西，其实是脚本只认 Windows。
 *
 * 仓库里已经有一份写对的（verify-dashboard-news-source.mjs 按 process.platform
 * 分支），这一层就是把它收成一份，别再抄第十九遍。
 *
 * `CHROME_PATH` 仍然最优先——CI 或自带 Chromium 的机器靠它指路。
 */
export function chromeCandidates() {
  if (process.platform === 'win32') {
    return [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      `${process.env.LOCALAPPDATA || ''}\\Google\\Chrome\\Application\\chrome.exe`,
    ];
  }
  if (process.platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      `${process.env.HOME || ''}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
    ];
  }
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium'];
}

/** 找到就返回路径；找不到返回 null（调用方自己决定怎么报错）。 */
export function findChrome() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  return chromeCandidates().find(p => p && existsSync(p)) || null;
}

/** 找不到就带着「怎么办」退出，而不是只丢一句「找不到 Chrome」。 */
export function requireChrome() {
  const chrome = findChrome();
  if (!chrome) {
    console.error(
      '找不到 Chrome —— 试过：' + chromeCandidates().join('、')
      + '\n设 CHROME_PATH 指向 Chrome / Chromium 可执行文件再跑一次。',
    );
    process.exit(1);
  }
  return chrome;
}
