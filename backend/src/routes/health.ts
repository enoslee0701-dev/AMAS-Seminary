import { access, constants, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Express } from 'express';
import { config, voiceCapability } from '../config.js';
import { db } from '../db.js';

const reachable = async (url: string): Promise<boolean> =>
  (await fetch(url, { signal: AbortSignal.timeout(3000), headers: { apikey: config.supabase.serviceKey ?? '' } })).status < 500;

/** 每一项依赖现在能不能用。探测失败只说「不行」，不带原因 —— 这个接口谁都能访问。 */
const CHECKS: Record<string, () => boolean | Promise<boolean>> = {
  localDatabase: () => Boolean(db.prepare('SELECT 1').get()),
  uploads: async () => {
    const dir = path.join(process.cwd(), 'uploads');
    await mkdir(dir, { recursive: true });   // 新服务器上还没有人传过文件
    await access(dir, constants.W_OK);
    return true;
  },
  supabase: () => Boolean(config.supabase.url && config.supabase.serviceKey) && reachable(`${config.supabase.url}/rest/v1/`),
};

export function registerHealthRoutes(app: Express): void {
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      ts: Date.now(),
      features: {
        gemini: Boolean(config.gemini.apiKey),
        /* 与 voice token 端点同一判据：三项缺一，token 端点就是 503 —— 这里不能报 true（T-029） */
        liveKit: voiceCapability().available,
      },
    });
  });

  /* 进程活着不等于能用。监控看这一条：任何一项依赖不行就是 503。 */
  app.get('/api/health/ready', async (_req, res) => {
    const results = await Promise.all(Object.entries(CHECKS).map(async ([name, check]) =>
      [name, await Promise.resolve().then(check).catch(() => false)] as const));
    const ok = results.every(([, up]) => up);
    res.status(ok ? 200 : 503).json({ ok, checks: Object.fromEntries(results) });
  });
}
