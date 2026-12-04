import type { Express } from 'express';
import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { aiDailyLimiter } from '../middleware/rateLimit.js';
import { askHandler, type AskModel } from '../ai/ask.js';

/** 等模型的上限。客户端等得比这久一点，好收到明确的答复。 */
const MODEL_TIMEOUT_MS = 20_000;

const askGemini: AskModel = async req => {
  const ai = new GoogleGenAI({ apiKey: config.gemini.apiKey });
  const res = await ai.models.generateContent({
    ...req,
    config: { ...req.config, abortSignal: AbortSignal.timeout(MODEL_TIMEOUT_MS) },
  });
  return res.text?.trim() ?? '';
};

export function registerAiRoutes(app: Express): void {
  app.post('/api/ai/ask', requireAuth, aiDailyLimiter, askHandler(askGemini, () => Boolean(config.gemini.apiKey)));
}
