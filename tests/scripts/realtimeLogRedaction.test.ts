import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * realtime 恢复流程的日志字段与脱敏边界 —— T-011 的静态检查。
 *
 * 行为层面（真的走一遍失败路径、截获日志）在
 * `backend/src/test/realtime-log-redaction.test.ts`。这里只读源码，钉住三件事：
 *
 * 1. **每一个 catch 都有归属**：要么是登记过的「记日志」恢复分支，要么是
 *    登记过的静默分支。新加一个 catch 而不在这里登记 → 转红，逼人先想清楚它记什么。
 * 2. **记日志的分支只能打 `safeErrorMessage(e)`**，不能直接打 `e.message`，
 *    也不能把 config / headers / token 之类的东西拼进日志。
 * 3. **前端重连分支不写日志，URL 里不带 token**（token 只走 Authorization 头）。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const ROOM_EVENTS = 'backend/src/realtime/roomEvents.ts';
const ROOM_STREAM = 'backend/src/routes/roomStream.ts';
const STORE = 'backend/src/staging/realtimeStore.ts';
const CLIENT = 'components/VoiceRoom/usePrayerRoomRealtime.ts';

/** 记日志的恢复分支：文件 → 日志前缀。 */
const LOGGED: Record<string, string[]> = {
  [ROOM_EVENTS]: [
    '[realtime] emit failed',
    '[realtime] eventsSince failed',
    '[realtime] currentEventId failed',
    '[realtime] retention sweep failed',
  ],
  [ROOM_STREAM]: ['[roomStream] membership recheck failed'],
};

/** 静默分支：文件 → 该 catch 块里必须出现的标志文本（说明它为什么静默）。 */
const SILENT: Record<string, string[]> = {
  [ROOM_EVENTS]: [
    '单个订阅者异常不影响其他人',   // dispatch：订阅者回调抛错
    '瞬时不可用时静默跳过',         // pollOnce：下一轮再试
  ],
  [ROOM_STREAM]: [],
};

/** 所有 catch 块（含 `catch {` 与 `catch (e) {`），返回块内文本。 */
function catchBlocks(src: string): string[] {
  const out: string[] = [];
  const re = /catch\s*(?:\(\s*\w+\s*\))?\s*\{/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') depth--;
    }
    out.push(src.slice(m.index, i));
  }
  return out;
}

/** 所有 console.* 调用的完整参数文本（按括号配平）。 */
function consoleCalls(src: string): string[] {
  const out: string[] = [];
  const re = /console\.(?:log|info|warn|error|debug)\s*\(/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')') depth--;
    }
    out.push(src.slice(m.index, i));
  }
  return out;
}

/** 日志参数里不得出现的东西（凭据本身或能直接带出凭据的对象）。 */
const FORBIDDEN_IN_LOG = [
  /\.message\b/, /\bconfig\b/, /\bheaders?\b/i, /authorization/i, /apikey/i,
  /serviceKey/i, /service_role/i, /\btoken\b/i, /password/i, /secret/i,
  /process\.env/, /\bprincipal\b/, /\bemail\b/i, /JSON\.stringify\(\s*(?:e|err|req)\b/,
];

describe('realtime 恢复分支日志脱敏（静态）', () => {
  for (const file of [ROOM_EVENTS, ROOM_STREAM]) {
    const src = read(file);

    it(`★ ${file}：每个 catch 都已登记（记日志 ${LOGGED[file].length} · 静默 ${SILENT[file].length}）`, () => {
      const blocks = catchBlocks(src);
      const unregistered = blocks.filter(b =>
        !LOGGED[file].some(tag => b.includes(tag)) && !SILENT[file].some(tag => b.includes(tag)));
      expect(unregistered, `未登记的 catch：\n${unregistered.join('\n---\n')}`).toEqual([]);
      expect(blocks.length).toBe(LOGGED[file].length + SILENT[file].length);
    });

    it(`★ ${file}：登记的恢复分支都在，且只打 safeErrorMessage(e)`, () => {
      const blocks = catchBlocks(src);
      for (const tag of LOGGED[file]) {
        const hit = blocks.filter(b => b.includes(tag));
        expect(hit, `恢复分支「${tag}」不见了`).toHaveLength(1);
        const m = /catch\s*\(\s*(\w+)\s*\)/.exec(hit[0]);
        expect(m, `「${tag}」要捕获异常变量才能脱敏`).not.toBeNull();
        expect(hit[0]).toContain(`safeErrorMessage(${m![1]})`);
      }
      for (const tag of SILENT[file]) {
        const hit = blocks.filter(b => b.includes(tag));
        expect(hit, `静默分支「${tag}」不见了`).toHaveLength(1);
        expect(consoleCalls(hit[0]), `静默分支「${tag}」不该写日志`).toEqual([]);
      }
    });

    it(`☐ ${file}：日志参数里不出现凭据相关字段`, () => {
      const calls = consoleCalls(src);
      expect(calls.length).toBe(LOGGED[file].length);
      for (const call of calls) {
        const args = call.replace(/safeErrorMessage\(\s*\w+\s*\)/g, '<safe>');
        for (const bad of FORBIDDEN_IN_LOG) {
          expect(bad.test(args), `日志里出现 ${bad}：${call}`).toBe(false);
        }
      }
    });
  }

  it('☐ 数据层不自己写日志 —— 错误一律抛给上面登记过的恢复分支', () => {
    expect(consoleCalls(read(STORE))).toEqual([]);
  });

  it('☐ 前端重连分支不写日志；流 URL 只带 since，不带 token', () => {
    const src = read(CLIENT);
    expect(consoleCalls(src)).toEqual([]);
    const url = /const url = ([\s\S]*?);/.exec(src)?.[1] ?? '';
    expect(url).toContain('since=');
    expect(url).not.toMatch(/token|auth|key/i);
    expect(src).toContain('fetchAuthed(url');
  });
});
