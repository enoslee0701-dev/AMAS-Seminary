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

describe('UI 流程脚本不受本机 .env.local 影响', () => {
  /* 这 13 个脚本都假设前端**没配后端**（离线横幅、「确定没送出」分支）。
     开发者本机 .env.local 常配着指向本地后端的 VITE_API_BASE_URL，后端又没起，
     于是 4 个脚本假红（2026-11-05 实测）。vite 里已存在的环境变量优先于 .env 文件，
     所以 runner 给子进程显式置空即可。 */
  it('★ 子进程环境把 VITE_API_BASE_URL 置空，其余照传', async () => {
    const { childEnv } = await import('../../scripts/run-ui-flows.mjs') as
      { childEnv: (b: Record<string, string>) => Record<string, string> };
    const env = childEnv({ VITE_API_BASE_URL: 'http://127.0.0.1:8787', PATH: '/bin', CHROME_PATH: '/c' });
    expect(env.VITE_API_BASE_URL).toBe('');
    expect(env.PATH).toBe('/bin');
    expect(env.CHROME_PATH).toBe('/c');
  });
});
