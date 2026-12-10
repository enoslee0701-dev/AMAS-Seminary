import express, { type Express, type Request, type Response } from 'express';
import { WebhookReceiver } from 'livekit-server-sdk';
import { config } from '../config.js';
import { stageStore } from '../stage/store.js';
import { applyVoiceWebhook } from '../stage/voiceWebhook.js';

/**
 * POST /api/voice/webhook — LiveKit 服务器的回调（第 2 期）。
 *
 * 身份靠签名：LiveKit 用 API key/secret 签一张 JWT 放在 Authorization 里，内含正文的 sha256。
 * 所以这里要拿**原始正文字符串**来验（LiveKit 发的是 application/webhook+json，全局 express.json 不会动它）。
 * 没配 LiveKit → 503；签名不对 → 401；验过的事件交给 stage/voiceWebhook.ts。
 *
 * LiveKit 那边的配置（livekit.yaml）：
 *   webhook:
 *     api_key: <与 LIVEKIT_API_KEY 相同>
 *     urls:
 *       - https://<后端域名>/api/voice/webhook
 */
export function registerVoiceWebhookRoutes(app: Express) {
  app.post('/api/voice/webhook', express.text({ type: () => true, limit: '64kb' }), async (req: Request, res: Response) => {
    const { apiKey, apiSecret } = config.liveKit;
    if (!apiKey || !apiSecret) return res.status(503).json({ error: 'NOT_CONFIGURED' });
    if (typeof req.body !== 'string' || !req.body) return res.status(400).json({ error: 'BAD_REQUEST' });
    let event;
    try {
      event = await new WebhookReceiver(apiKey, apiSecret).receive(req.body, req.get('Authorization') ?? undefined);
    } catch {
      return res.status(401).json({ error: 'BAD_SIGNATURE' });
    }
    const outcome = applyVoiceWebhook(stageStore, event);
    res.json({ ok: true, outcome });
  });
}
