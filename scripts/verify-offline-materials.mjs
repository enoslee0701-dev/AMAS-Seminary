#!/usr/bin/env node
/**
 * 讲义离线留存 —— 监督可以直接跑的窄入口。
 *
 *   node scripts/verify-offline-materials.mjs
 *
 * 验的是「已离线保存」这句话到底有没有凭据：
 *
 *   tests/services/courseMaterialStore.test.ts
 *     字节   存进去读出来**逐字节相同**；Blob 出口同一份字节
 *     隔离   换账号既列不到也读不出；没有身份一个字节都不写；不是你的删不掉
 *     容量   超软上限拒绝新文件、既有文件原封不动；重存同一份不被自己挡住
 *     失败   事务中止 / IDB 不可用一律回报失败，绝不谎称保存成功
 *     删除   只有显式调用才删
 *   tests/components/courseOfflineMaterials.test.tsx
 *     真实组件 + 真实存储层（fake-indexeddb）：
 *     点「离线保存到这台设备」→ 落盘成功才出现「已离线保存」徽标；
 *     取不到字节 / 空间满了都不出徽标并说清原因；
 *     断网重开（服务器列不出来）仍列得出、打得开，读到的是当初那些字节；
 *     换账号看不到也打不开；点了「删除离线文件」才删。
 *
 * **合成数据**：几十字节的假 PDF，不下载任何真实版权讲义；不连后端、不碰真实账号。
 * 真机上的配额 / 隐私模式行为 NOT_RUN。退出码即结论。
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'tests/services/courseMaterialStore.test.ts',
  'tests/components/courseOfflineMaterials.test.tsx',
];
console.log('[verify-offline-materials] 合成讲义，替身网络，真实 IndexedDB 行为由 fake-indexeddb 提供');
for (const f of files) console.log('  -', f);
const r = spawnSync('npx', ['vitest', 'run', ...files], { cwd: repo, stdio: 'inherit', env: process.env });
const code = r.status ?? 1;
console.log(`\n[verify-offline-materials] 结论：${code === 0 ? 'PASS' : 'FAIL'}（真机配额 / 隐私模式 NOT_RUN）`);
process.exit(code);
