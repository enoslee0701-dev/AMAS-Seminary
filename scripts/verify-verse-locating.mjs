#!/usr/bin/env node
/**
 * 「按节定位」整条用户链 —— 监督可以直接跑的窄入口。
 *
 *   node scripts/verify-verse-locating.mjs
 *
 * 原始需求里点名的那条：`docs/project-memory/CURRENT_STATE.md「当前未实现」`
 * 的「按节定位的 UI（后端已支持 verse，阅读器无入口）」。后端 / service / hook
 * 一直带着 verse 走，缺的是阅读器这一端 —— 入口、恢复、以及**跟随者那边真的
 * 到那一节**。这个入口把三个文件串起来跑：
 *
 *   tests/services/personalReadingVerse.test.ts
 *     存储层    verse 可选、旧记录照常有效、章坏了整条丢、节坏了只丢节
 *   tests/components/VoiceRoom/personalReadingPosition.test.tsx
 *     我自己的  退出再进来回到原处、按身份分桶、写不进去要说、
 *               晚到的请求不许改屏也不许套节（五道守卫）
 *   tests/components/VoiceRoom/verseFollowLocate.test.tsx
 *     房间那边  主持人发布 3:16 → 跟随者高亮并滚到第 16 节；
 *               回到房间进度带节；换节跟着换；同位置反复轮询不反复拽人；
 *               恢复要滚屏；自己点的那一节不滚；同章换节发得出去
 *   tests/components/VoiceRoom/autoShareReading.test.tsx
 *     主动共享  主持人开「同步我的位置」后翻到哪房间就到哪（节流 3s、只发最新）；
 *               不开就照旧不广播；关掉即停；失败（409/429/网络）停机并说实话；
 *               离开房间后挂起的那次不再发；跟随者暂停后不被拉动、个人进度不被改写
 *   tests/services/roomReadingErrorCodes.test.ts
 *     失败分档  429 是限流不是服务故障（后端 30 次/分钟/人），409/403/400/503 不变
 *
 * 三条不可破坏的，用例里各有断言钉着：
 *   选个人节仍不发布 · 跟随不覆盖个人进度 · 晚到的请求不串场
 *
 * **不连后端、不碰真实账号 / 真实房间**：网络全是本机替身。
 * 真机与真实多人房间 NOT_RUN —— 这个入口不产生那方面的结论。
 * 退出码即结论：0 全过，非 0 有失败。
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'tests/services/personalReadingVerse.test.ts',
  'tests/services/roomReadingErrorCodes.test.ts',
  'tests/components/VoiceRoom/personalReadingPosition.test.tsx',
  'tests/components/VoiceRoom/verseFollowLocate.test.tsx',
  'tests/components/VoiceRoom/autoShareReading.test.tsx',
];
console.log('[verify-verse-locating] 按节定位 + 主动共享整链，替身网络，不碰真实房间/账号');
for (const f of files) console.log('  -', f);
const r = spawnSync('npx', ['vitest', 'run', ...files], { cwd: repo, stdio: 'inherit', env: process.env });
const code = r.status ?? 1;
console.log(`\n[verify-verse-locating] 结论：${code === 0 ? 'PASS' : 'FAIL'}（真机 / 真实多人房间 NOT_RUN）`);
process.exit(code);
