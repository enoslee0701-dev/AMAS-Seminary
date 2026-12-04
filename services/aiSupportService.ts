// aiSupportService — 智能客服的应答逻辑。
//
//   1. 学院开通了 AI 助手 → 经后端回答，只依据 content/supportFaq.ts 里的资料。
//   2. 没开通或没答上 → 用同一份资料按关键词给现成答复，用户不会等在报错上。

import { SUPPORT_FAQ, SUPPORT_DEFAULT_ANSWER, type FaqEntry } from '../content/supportFaq';
import { aiFailed, aiReachable, askAi, type AiAnswer } from './geminiService';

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
  if (!aiReachable()) return faqReply(question, false);
  const answer: AiAnswer | 'timeout' = await withTimeout(askAi('support', question, {
    facts: SUPPORT_FAQ.map(e => `- ${e.answer}`).join('\n'),
    history: history.slice(-8),
  }), SUPPORT_TIMEOUT_MS);
  if (answer === 'timeout') return faqReply(question, true);
  if (aiFailed(answer)) {
    /* 学院没开通 AI：本来就是现成答复，不算掉下来。 */
    return faqReply(question, answer.reason !== 'not-configured');
  }
  return { text: answer.text, source: 'ai', degraded: false, matched: true };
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
