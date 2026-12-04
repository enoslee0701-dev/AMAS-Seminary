// aiSupportService — AMAS 智能客服的应答逻辑。
//
// 双模式：
//   1. 配置了 GEMINI_API_KEY → Gemini 以客服身份回答（带学院知识背景）。
//   2. 未配置 → 内置 FAQ 知识库按关键词匹配回答，保证开箱可用。
// 两种模式都是纯前端调用，失败时永远回落到 FAQ，不会让用户等在报错上。

import { GoogleGenAI } from '@google/genai';

import { SUPPORT_FAQ, SUPPORT_DEFAULT_ANSWER, type FaqEntry } from '../content/supportFaq';

const SCHOOL_CONTEXT = `你是亚洲宣教神学院（AMAS）App 里的客服。用简体中文回答，一般 2 到 4 句。
只根据下面的资料回答与学院和 App 有关的问题；资料里没有的，就说不知道，请对方联系教务处。不要猜，不要承诺。

${SUPPORT_FAQ.map(e => `- ${e.answer}`).join('\n')}`;

export const QUICK_QUESTIONS = ['如何报名入学？', '有哪些学位课程？', '怎么上课和拿学分？', '如何开具证明？'];

/** 命中的那条 FAQ；一条都没撞上就是 null（调用方据此说「没有现成答案」）。 */
function faqEntryFor(question: string): FaqEntry | null {
  const q = question.toLowerCase();
  let best: FaqEntry | null = null;
  let bestHits = 0;
  for (const entry of SUPPORT_FAQ) {
    const hits = entry.keywords.filter(k => q.includes(k.toLowerCase())).length;
    if (hits > bestHits) { best = entry; bestHits = hits; }
  }
  return best;
}

let _ai: GoogleGenAI | null = null;
function getAi(): GoogleGenAI | null {
  if (_ai) return _ai;
  const apiKey = process.env.API_KEY;
  if (!apiKey) return null;
  _ai = new GoogleGenAI({ apiKey });
  return _ai;
}

/**
 * 等模型的上限（C-014）。原来没有上限：模型或代理挂住时这个 Promise 永远不落地，
 * 界面的 busy 就一直为真 —— 打字气泡转个不停、发送按钮永久禁用，
 * 用户既拿不到答复也发不了第二句。超时按「这次没答上」处理，落回 FAQ 并标明降级。
 */
export const SUPPORT_TIMEOUT_MS = 12_000;

/** 到点就以 timeout 收场；正常返回时清掉计时器，别把进程拖住。 */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | 'timeout'> {
  return new Promise<T | 'timeout'>(resolve => {
    const t = setTimeout(() => resolve('timeout'), ms);
    p.then(
      v => { clearTimeout(t); resolve(v); },
      () => { clearTimeout(t); resolve('timeout'); },
    );
  });
}

export function isSmartMode(): boolean {
  return Boolean(process.env.API_KEY);
}

/**
 * 一次答复，连同**它是哪来的**。
 *
 * 原来只回一个字符串：智能模式失败时默默落回 FAQ 关键词匹配，而界面顶上
 * 还写着「AI 在线」。用户拿到一段现成文本，没有任何办法分辨
 *
 * ```
 * 这是模型针对我这句话答的   还是   关键词撞上的一条现成 FAQ
 * ```
 *
 * FAQ 只按关键词命中 —— 问「学费能不能退」会撞上「学费」那条，答的是
 * 「费用因课程而异」。答非所问本身不致命，**把它说成 AI 的回答**才是。
 */
export interface SupportReply {
  text: string;
  /** 'ai' = 模型答的；'faq' = 内置知识库里的现成答复。 */
  source: 'ai' | 'faq';
  /** 本来该由模型回答，这次没成（连不上 / 空回复），落回了 FAQ。 */
  degraded: boolean;
  /** FAQ 是否真的撞上了关键词；false 表示给的是那句「暂时没有现成的答案」。 */
  matched: boolean;
}

/**
 * 获取客服回复。history 传入近几轮对话（user/assistant 交替）供 Gemini 参考。
 */
export async function getSupportReply(
  question: string,
  history: { role: 'user' | 'model'; text: string }[] = [],
): Promise<SupportReply> {
  const ai = getAi();
  let degraded = false;
  if (ai) {
    try {
      const contents = [
        ...history.slice(-8).map(m => ({ role: m.role, parts: [{ text: m.text }] })),
        { role: 'user' as const, parts: [{ text: question }] },
      ];
      const response = await withTimeout(ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents,
        config: { systemInstruction: SCHOOL_CONTEXT, temperature: 0.5 },
      }), SUPPORT_TIMEOUT_MS);
      if (response === 'timeout') {
        console.warn(`[aiSupport] Gemini 超过 ${SUPPORT_TIMEOUT_MS}ms 没答复，落回 FAQ`);
        degraded = true;
        return faqReply(question, degraded);
      }
      const text = response.text?.trim();
      if (text) return { text, source: 'ai', degraded: false, matched: true };
      /* 模型回了个空的 —— 跟连不上一样，这次不是模型答的。 */
      degraded = true;
    } catch (err) {
      console.warn('[aiSupport] Gemini failed, falling back to FAQ:', err);
      degraded = true;
    }
  }
  return faqReply(question, degraded);
}

/** 内置知识库的现成答复。`degraded` 说明这次本该由模型回答。 */
function faqReply(question: string, degraded: boolean): SupportReply {
  const hit = faqEntryFor(question);
  return {
    text: hit ? hit.answer : SUPPORT_DEFAULT_ANSWER,
    source: 'faq',
    degraded,
    matched: Boolean(hit),
  };
}
