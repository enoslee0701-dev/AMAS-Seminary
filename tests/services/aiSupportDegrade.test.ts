import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 智能客服连不上时，答复的来源要说清楚。
 *
 * ## 缺口
 *
 * 配了 API_KEY 就走 Gemini，失败（网络 / 配额 / 空回复）时**默默**回落到
 * 内置 FAQ 的关键词匹配 —— 界面顶上还写着「AI 在线」，用户拿到一段现成
 * 文本，却没有任何办法知道：
 *
 * ```
 * 这是 AI 针对我这句话答的        还是   关键词撞上的一条现成 FAQ
 * ```
 *
 * 两者差别很大：FAQ 只按关键词命中，问「学费能不能退」会撞上「学费」那条，
 * 答的是「费用因课程而异」。答非所问本身不致命，**把它说成 AI 的回答**才是。
 *
 * 处置：`getSupportReply` 连同来源一起返回（ai / faq），并标出这次是不是
 * 从智能模式掉下来的；界面据此加一句说明。答复文字本身不改。
 *
 * 本机 fixture：Gemini 客户端替身，不发真实请求、不用真实密钥。
 */

const generateContent = vi.fn();
vi.mock('@google/genai', () => ({
  GoogleGenAI: class { models = { generateContent: (...a: unknown[]) => generateContent(...a) }; },
}));

const svc = () => import('../../services/aiSupportService');

beforeEach(() => {
  vi.resetModules();
  generateContent.mockReset();
  process.env.API_KEY = '';
});
afterEach(() => { delete process.env.API_KEY; });

describe('没配密钥：本来就是 FAQ，不谈降级', () => {
  it('★ 来源是 faq，没有降级一说', async () => {
    const r = await (await svc()).getSupportReply('如何报名入学？');
    expect(r.source).toBe('faq');
    expect(r.degraded).toBe(false);
    expect(r.text).toContain('报名');
  });

  it('★ 一条都没撞上时照实说没有现成答案', async () => {
    const r = await (await svc()).getSupportReply('请问食堂几点开门');
    expect(r.matched).toBe(false);
    expect(r.text).toContain('暂时没有现成的答案');
  });
});

describe('配了密钥', () => {
  it('★ 答得出来就是 ai', async () => {
    process.env.API_KEY = 'test-key-not-real';
    generateContent.mockResolvedValue({ text: '这是模型的回答。' });
    const r = await (await svc()).getSupportReply('如何报名入学？');
    expect(r.source).toBe('ai');
    expect(r.degraded).toBe(false);
    expect(r.text).toBe('这是模型的回答。');
  });

  it('★ 连不上就落回 FAQ，并且标明这是降级来的', async () => {
    process.env.API_KEY = 'test-key-not-real';
    generateContent.mockRejectedValue(new TypeError('Failed to fetch'));
    const r = await (await svc()).getSupportReply('如何报名入学？');
    expect(r.source).toBe('faq');
    expect(r.degraded, '掉下来了却不说，界面上仍写着 AI 在线').toBe(true);
  });

  it('★ 模型回了个空的，同样算降级', async () => {
    process.env.API_KEY = 'test-key-not-real';
    generateContent.mockResolvedValue({ text: '   ' });
    const r = await (await svc()).getSupportReply('如何报名入学？');
    expect(r.source).toBe('faq');
    expect(r.degraded).toBe(true);
  });
});

describe('降级时界面要说一句', () => {
  it('★ 组件把这句话画出来', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/AIServiceChat.tsx', 'utf8');
    expect(src).toContain('degraded');
    expect(src).toContain('连不上');
  });
});
