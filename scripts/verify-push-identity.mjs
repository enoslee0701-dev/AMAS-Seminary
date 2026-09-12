#!/usr/bin/env node
/**
 * 推送身份生命周期 —— 监督可以直接跑的短入口。
 *
 *   node scripts/verify-push-identity.mjs
 *
 * 跑的是这四个隔离用例文件（插件与 fetch 全是替身）：
 *
 *   tests/services/fetchAuthedIdentityWindow.test.ts  **真实 fetchAuthed** + 网络替身：
 *                                                   取令牌那段等待里换账号
 *   tests/services/pushIdentityLifecycle.test.ts    注册/注销全程换人、登出、A→B→A
 *   tests/services/pushUnregisterSemantics.test.ts  平台探测失败、监听移除失败、撤销各原因
 *   tests/components/pushToggleAsync.test.tsx       界面层：迟到回调、落盘失败、关闭措辞
 *   tests/components/pushToggleIdentity.test.tsx    开关状态按账号分桶
 *
 * **不申请真实系统权限、不注册真实设备令牌、不发真实网络请求、不碰真实账号。**
 * 真机仍然 NOT_RUN —— 这个脚本证明不了真设备上的行为，只证明这几条代码路径。
 * 退出码即结论：0 全过，非 0 有失败。
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'tests/services/fetchAuthedIdentityWindow.test.ts',
  'tests/services/pushIdentityLifecycle.test.ts',
  'tests/services/pushUnregisterSemantics.test.ts',
  'tests/components/pushToggleAsync.test.tsx',
  'tests/components/pushToggleIdentity.test.tsx',
];

console.log('[verify-push-identity] 运行隔离用例（替身，不碰真实推送 / 账号）');
for (const f of files) console.log('  -', f);

const r = spawnSync('npx', ['vitest', 'run', ...files], {
  cwd: repo,
  stdio: 'inherit',
  env: process.env,
});

const code = r.status ?? 1;
console.log(`\n[verify-push-identity] 结论：${code === 0 ? 'PASS' : 'FAIL'}（真机 NOT_RUN）`);
process.exit(code);
