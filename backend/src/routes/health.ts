import type { Express } from 'express';
import { config } from '../config.js';

export function registerHealthRoutes(app: Express): void {
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      ts: Date.now(),
      features: {
        gemini: Boolean(config.gemini.apiKey),
        /* 与 voice token 端点同一判据：三项缺一，token 端点就是 503 —— 这里不能报 true（T-029） */
        liveKit: Boolean(config.liveKit.url && config.liveKit.apiKey && config.liveKit.apiSecret),
      },
    });
  });
}
