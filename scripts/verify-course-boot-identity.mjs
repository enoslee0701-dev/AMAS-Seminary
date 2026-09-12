#!/usr/bin/env node
/**
 * 课程启动进度 · 交错场景 —— 监督可以直接跑的短入口。
 *
 *   node scripts/verify-course-boot-identity.mjs
 *
 * 跑的是这三个文件：
 *
 *   tests/components/appAccountSwitchBoot.test.tsx    **走真实退出 / 登录 UI**：换账号后
 *                                                     目录与进度要为新账号重新加载，
 *                                                     旧账号的数字不留在屏幕上
 *   tests/components/appCourseBootIdentity.test.tsx   **挂真的 App**：启动请求在飞时
 *                                                     换账号 / 登出，甲的服务端进度
 *                                                     不许落进乙的桶或屏幕
 *   tests/components/courseBootScheduling.test.tsx    React 调度：离散 / 非离散更新下
 *                                                     迟到响应不许顶回屏幕上的新进度
 *   tests/services/courseBootChain.test.ts            启动链路：缓存缺失 / 坏 / 抛错、
 *                                                     离线重启、三方合并
 *
 * 服务层全部替身：**不连后端、不碰真实账号、不发真实请求**。
 * 真机与真实后台仍然 NOT_RUN —— 这个脚本只证明这几条代码路径。
 * 退出码即结论：0 全过，非 0 有失败。
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'tests/components/appAccountSwitchBoot.test.tsx',
  'tests/components/appCourseBootIdentity.test.tsx',
  'tests/components/courseBootScheduling.test.tsx',
  'tests/services/courseBootChain.test.ts',
];

console.log('[verify-course-boot-identity] 运行隔离用例（替身，不碰真实后端 / 账号）');
for (const f of files) console.log('  -', f);

const r = spawnSync('npx', ['vitest', 'run', ...files], { cwd: repo, stdio: 'inherit', env: process.env });
const code = r.status ?? 1;
console.log(`\n[verify-course-boot-identity] 结论：${code === 0 ? 'PASS' : 'FAIL'}（真机 / 真实后台 NOT_RUN）`);
process.exit(code);
