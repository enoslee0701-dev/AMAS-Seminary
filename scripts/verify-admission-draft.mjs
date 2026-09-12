#!/usr/bin/env node
/**
 * 入学申请 / 开具证明的**本机草稿** —— 监督可以直接跑的窄入口。
 *
 *   node scripts/verify-admission-draft.mjs
 *
 * 对应的原始需求：这两张表**没有任何接收方**（前端无服务、后端无路由），
 * 所以界面只说「还没有送到学院」，并把内容按账号留在本机当底稿。
 * 这个入口验的就是那份底稿的三件事：
 *
 *   tests/components/College/admissionDraftIdentity.test.tsx
 *     归属   只进当时那个账号的桶；没有身份一个字都不写；填到一半换人进新账号的桶
 *     说法   存不下就不显示成「留在这台设备上」
 *     输入   存不下时「知道了」不清空刚填的内容（那是用户唯一的底稿）
 *   tests/components/College/admissionSubmitHonesty.test.tsx
 *     不说「提交成功」、给教务处邮箱、留档按账号分桶、不声称账号级安全隔离
 *
 * **不接任何真实收件 / 申请后台，不发真实申请，不碰真实数据。**
 * 退出码即结论：0 全过，非 0 有失败。
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'tests/components/College/admissionDraftIdentity.test.tsx',
  'tests/components/College/admissionSubmitHonesty.test.tsx',
];
console.log('[verify-admission-draft] 只验本机草稿，不接任何真实收件后台');
for (const f of files) console.log('  -', f);
const r = spawnSync('npx', ['vitest', 'run', ...files], { cwd: repo, stdio: 'inherit', env: process.env });
const code = r.status ?? 1;
console.log(`\n[verify-admission-draft] 结论：${code === 0 ? 'PASS' : 'FAIL'}（真机 / 真实后台 NOT_RUN）`);
process.exit(code);
