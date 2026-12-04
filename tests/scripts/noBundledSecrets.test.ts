/**
 * AI 密钥不进安装包（方案 三-4 · S1-01）。
 * 改之前 vite.config.ts 把 GEMINI_API_KEY 直接编进前端代码，任何人都能从安装包里取出来。
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const files = (dir: string): string[] => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);

it('★ 构建配置不注入密钥，前端代码不直连模型', () => {
  const suspects = ['vite.config.ts', 'App.tsx', 'index.tsx', ...files('components'), ...files('services')]
    .filter(f => /process\.env\.(GEMINI_)?API_KEY|env\.GEMINI_API_KEY|@google\/genai/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  expect(suspects).toEqual([]);
});
