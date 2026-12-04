import type { Request, Response } from 'express';
import { buildAiRequest, type AiRequest } from './policy.js';

export type AskModel = (req: AiRequest) => Promise<string>;

/**
 * POST /api/ai/ask  { purpose: 'theology' | 'support', question, facts?, history? } → { text }
 *
 * 密钥、模型、系统指令都在服务器上（见 ../ai/policy）。问题与答复不写日志。
 */
export function askHandler(ask: AskModel, configured: () => boolean) {
  return async (req: Request, res: Response): Promise<void> => {
    const built = buildAiRequest(req.body);
    if (typeof built === 'string') { res.status(400).json({ error: built }); return; }
    if (!configured()) { res.status(503).json({ error: 'AI is not configured.', code: 'AI_NOT_CONFIGURED' }); return; }
    try {
      const text = await ask(built);
      if (!text) { res.status(502).json({ error: 'Empty answer.', code: 'AI_EMPTY' }); return; }
      res.status(200).json({ text });
    } catch (e) {
      console.error('[ai] model call failed:', (e as Error).name);
      res.status(502).json({ error: 'The model did not answer.', code: 'AI_FAILED' });
    }
  };
}
