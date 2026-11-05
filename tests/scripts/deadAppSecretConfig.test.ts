import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * APP_SECRET 的两处死配置（OPEN_ISSUES #20 / RB-25）。
 *
 * 1. `VITE_APP_SECRET`：前端早已不读它，但 `.env.example` 一直留着可填的那一行。
 *    VITE_ 前缀会被打进前端 bundle —— 谁照模板填上 APP_SECRET，就等于公开了机器管理员凭据。
 *    模板里只留说明，不留可赋值的键。
 * 2. `requireAppSecret` 中间件：零路由挂载。APP_SECRET 的真实入口只有 requireAuth 的
 *    service principal 与 checkWsAuthToken（Gemini WS），这两条不受影响。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SKIP_DIRS = new Set(['node_modules', 'dist', 'backend', 'tests', 'ios', 'android', 'docs', '.git']);

function frontendSources(dir = ROOT): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...frontendSources(p));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('APP_SECRET 死配置已清除', () => {
  it('.env.example 不再提供可赋值的 VITE_APP_SECRET', () => {
    expect(read('.env.example')).not.toMatch(/^\s*VITE_APP_SECRET\s*=/m);
  });

  it('前端源码不读取 VITE_APP_SECRET', () => {
    const hits = frontendSources().filter(f => fs.readFileSync(f, 'utf8').includes('VITE_APP_SECRET'));
    expect(hits.map(f => path.relative(ROOT, f))).toEqual([]);
  });

  it('requireAppSecret 中间件已删除，APP_SECRET 的两条真实入口仍在', () => {
    const auth = read('backend/src/middleware/auth.ts');
    expect(auth).not.toMatch(/requireAppSecret/);
    expect(auth).toMatch(/export function checkWsAuthToken/);
    expect(auth).toMatch(/config\.appSecret && constantTimeStringEqual\(presented, config\.appSecret\)/);
  });
});
