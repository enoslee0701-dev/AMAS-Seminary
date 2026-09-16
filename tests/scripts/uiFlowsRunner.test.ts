import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * C-017 · UI 流程脚本的并行 runner。
 *
 * 覆盖范围就是 `UI_FLOW_SCRIPTS` 这份清单。并行化是为了省时间，
 * **不能顺手少跑一条** —— 这里把清单与「串行时代那 13 条」逐字对上，
 * 并确认每个文件真的存在、package.json 的入口指向 runner。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = await import('../../scripts/run-ui-flows.mjs') as { UI_FLOW_SCRIPTS: string[] };

/** 2026-09-16 之前 package.json 里 `verify:ui-flows` 串联的那 13 条，逐字抄下来。 */
const SERIAL_ERA = [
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

describe('C-017 · runner 覆盖范围', () => {
  it('★ 清单与串行时代完全一致，一条不少', () => {
    expect(mod.UI_FLOW_SCRIPTS).toEqual(SERIAL_ERA);
  });

  it('☐ 清单里每个脚本文件都存在', () => {
    for (const s of mod.UI_FLOW_SCRIPTS) {
      expect(fs.existsSync(path.join(ROOT, 'scripts', s)), s).toBe(true);
    }
  });

  it('★ package.json 的 verify:ui-flows 走 runner，而不是再串一遍', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['verify:ui-flows']).toBe('node scripts/run-ui-flows.mjs');
  });
});
