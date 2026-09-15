import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * C-009 · `.gitignore` 里写了却不生效的规则。
 *
 * 根目录 .gitignore 有一行：
 *
 * ```
 * .tmp-shots/          # 回归探针的截图输出（每次跑一个新目录）
 * ```
 *
 * gitignore **不支持行内注释**：`#` 只在行首才是注释。这一行被当成一个
 * 以 `.tmp-shots/ … # 回归探针…` 为字面内容的模式，什么都匹配不上 ——
 * 于是回归截图（scripts/helpers/shot-dir.mjs 写到 .tmp-shots/<域>/<时间>-<pid>/）
 * 一直作为未跟踪文件挂在 git status 里，随时可能被 `git add -A` 整批带进提交。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const ignored = (rel: string) =>
  spawnSync('git', ['check-ignore', '-q', '--no-index', rel], { cwd: ROOT }).status === 0;

describe('C-009 · .gitignore 规则真的生效', () => {
  it('★ 回归截图目录 .tmp-shots/ 被忽略', () => {
    expect(ignored('.tmp-shots/rooms/2026-09-16T00-00-00-000Z-1/讲道室.png')).toBe(true);
    expect(ignored('.tmp-shots/phase5/2026-09-16T00-00-00-000Z-1/history-list.png')).toBe(true);
  });

  it('★ 任何规则行都不带行内注释（gitignore 只认行首 #）', () => {
    const lines = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/);
    const bad = lines
      .map((l, i) => ({ l, n: i + 1 }))
      .filter(({ l }) => l.trim() && !l.trimStart().startsWith('#') && /\s#/.test(l));
    expect(bad.map(b => `${b.n}: ${b.l}`)).toEqual([]);
  });

  it('☐ 用户证据截图 screenshots/ 不受影响', () => {
    expect(ignored('screenshots/rooms/讲道室.png')).toBe(false);
  });
});
