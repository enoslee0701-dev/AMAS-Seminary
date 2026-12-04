/**
 * AI 助手。**一律经学院后端**：密钥、模型、教义与牧养界线都在服务器上（backend/src/ai/policy.ts），
 * App 里没有密钥，也改不了那些规矩。
 */
import { fetchAuthed, getAccessToken } from './authService';

/**
 * 一次问答的结果。**成败分开，措辞归界面** —— 一条系统错误不能被署名成 AI 的神学回答。
 *
 *   not-configured  学院没有开通，或没有登录可用的账号
 *   quota           今天问够了
 *   empty           模型给了空答复
 *   error           没等到答复（断网、超时、服务器出错）
 */
export type AiAnswer =
  | { ok: true; text: string }
  | { ok: false; reason: 'not-configured' | 'quota' | 'error' | 'empty' };

/** 本仓 tsconfig 没开 strictNullChecks，`if (answer.ok)` 收窄不了联合类型。 */
export function aiFailed(a: AiAnswer): a is Extract<AiAnswer, { ok: false }> {
  return a.ok !== true;
}

export interface AskOptions {
  /** 只许依据的资料（客服用）。 */
  facts?: string;
  history?: { role: 'user' | 'model'; text: string }[];
}

const apiBase = (): string =>
  String((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

/** 有没有可能问得到。真正开没开通，问了才知道。 */
export const aiReachable = (): boolean => Boolean(apiBase() && getAccessToken());

export async function askAi(
  purpose: 'theology' | 'support', question: string, options: AskOptions = {},
): Promise<AiAnswer> {
  if (!aiReachable()) return { ok: false, reason: 'not-configured' };
  try {
    const res = await fetchAuthed(`${apiBase()}/api/ai/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purpose, question, ...options }),
    });
    const body = await res.json().catch(() => ({})) as { text?: string; code?: string };
    if (res.ok) {
      const text = body.text?.trim();
      return text ? { ok: true, text } : { ok: false, reason: 'empty' };
    }
    if (body.code === 'AI_EMPTY') return { ok: false, reason: 'empty' };
    if (res.status === 429) return { ok: false, reason: 'quota' };
    /* 401 / 403：这个账号还用不了；404 / AI_NOT_CONFIGURED：学院还没开通。 */
    if ([401, 403, 404].includes(res.status) || body.code === 'AI_NOT_CONFIGURED') return { ok: false, reason: 'not-configured' };
    return { ok: false, reason: 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

/** 图书馆的学习助手。 */
export const generateTheologicalResponse = (query: string): Promise<AiAnswer> => askAi('theology', query);
