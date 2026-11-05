#!/usr/bin/env node
/**
 * 真浏览器 UI 流程脚本的并行跑法（C-017）。
 *
 * 原来 `verify:ui-flows` 是 13 条 `node scripts/verify-xxx.mjs` 用 `&&` 串起来：
 * 每条各起一次 vite dev + 一个 Chrome，串行跑完实测 **1544s（约 26 分钟）**，
 * 而且前面任一条红了后面就不跑（覆盖被截断，见 T-032 与 C-011 的记录）。
 *
 * 每个脚本自带 `freePort()` + 自己的 vite 与 Chrome，互不共享状态，所以可以并行。
 * 本 runner 只做三件事：按并发跑、**每条都跑完**、逐条报结果并在末尾汇总。
 *
 * 用法：
 *   node scripts/run-ui-flows.mjs                 # 全部，默认并发 3
 *   node scripts/run-ui-flows.mjs touch modal     # 只跑名字里含这些词的
 *   UI_FLOWS_CONCURRENCY=1 node scripts/run-ui-flows.mjs   # 退回串行（排障用）
 *
 * 退出码：全部通过 0；任一失败 1（并打印失败脚本的完整输出）。
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

/** 覆盖范围就是这一份清单；改动它等于改动验证覆盖（tests/scripts/uiFlowsRunner.test.ts 钉着）。 */
export const UI_FLOW_SCRIPTS = [
  'verify-discover-exit.mjs',
  'verify-dashboard-search-a11y.mjs',
  'verify-global-search-modal.mjs',
  'verify-touch-targets.mjs',
  'verify-modal-layering.mjs',
  'verify-course-flow.mjs',
  'verify-assessment-resume.mjs',
  'verify-custom-groups.mjs',
  'verify-chat-composer.mjs',
  'verify-chat-identity.mjs',
  'verify-assessment-identity.mjs',
  'verify-cooperation-identity.mjs',
  'verify-personal-records-identity.mjs',
];

/** 每条脚本自己起 vite + Chrome，并发太高会互相抢 CPU 让等待型断言变脆。 */
const DEFAULT_CONCURRENCY = 3;

/**
 * 子进程环境：这些脚本都假设前端没配后端。开发者本机 .env.local 若配了
 * VITE_API_BASE_URL（后端又没起），会让 4 个脚本假红 —— vite 中已存在的环境变量
 * 优先于 .env 文件，所以这里显式置空（2026-11-05）。
 */
export const childEnv = base => ({ ...base, VITE_API_BASE_URL: '' });

function runOne(script) {
  return new Promise(resolve => {
    const started = Date.now();
    const p = spawn(process.execPath, [path.join('scripts', script)], {
      cwd: process.cwd(), env: childEnv(process.env), stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    p.stdout.on('data', c => { out += c.toString(); });
    p.stderr.on('data', c => { out += c.toString(); });
    p.on('error', err => resolve({ script, code: 1, out: `${out}\n${err.message}`, ms: Date.now() - started }));
    p.on('exit', code => resolve({ script, code, out, ms: Date.now() - started }));
  });
}

/** 取脚本自己打印的那行计数（如 `47/47 PASS`），拿不到就给个空串。 */
const tally = out => (out.match(/^\d+\/\d+ PASS$/m) ?? [''])[0];

export async function runUiFlows(scripts, concurrency) {
  const queue = [...scripts];
  const results = [];
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, async () => {
    for (;;) {
      const script = queue.shift();
      if (!script) return;
      const r = await runOne(script);
      results.push(r);
      const secs = (r.ms / 1000).toFixed(0);
      console.log(`${r.code === 0 ? 'PASS' : 'FAIL'}  ${script}  ${tally(r.out)}  (${secs}s)`);
    }
  });
  await Promise.all(workers);
  return results;
}

const isCli = process.argv[1] && process.argv[1].endsWith('run-ui-flows.mjs');
if (isCli) {
  const filters = process.argv.slice(2);
  const scripts = filters.length
    ? UI_FLOW_SCRIPTS.filter(s => filters.some(f => s.includes(f)))
    : UI_FLOW_SCRIPTS;
  if (!scripts.length) {
    console.error(`没有匹配的脚本：${filters.join(' ')}`);
    process.exit(2);
  }
  const concurrency = Number(process.env.UI_FLOWS_CONCURRENCY ?? DEFAULT_CONCURRENCY) || DEFAULT_CONCURRENCY;
  const t0 = Date.now();
  console.log(`== UI flows：${scripts.length} 个脚本，并发 ${concurrency} ==`);
  const results = await runUiFlows(scripts, concurrency);

  const failed = results.filter(r => r.code !== 0);
  for (const r of failed) {
    console.error(`\n===== ${r.script} 的完整输出（退出码 ${r.code}）=====`);
    console.error(r.out.trimEnd());
  }
  const total = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(`\n== ${results.length - failed.length}/${results.length} 个脚本通过，用时 ${total}s ==`);
  if (failed.length) {
    console.error(`失败：${failed.map(r => r.script).join(', ')}`);
    process.exit(1);
  }
}
