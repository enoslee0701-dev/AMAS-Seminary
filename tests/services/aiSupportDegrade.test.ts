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
 * 本机 fixture：后端接口替身，不发真实请求、不用真实密钥。
 */

/* 模型现在只在后端（S1-01）：替身从「浏览器里的模型客户端」换成「后端的 /api/ai/ask」，
   下面每一条断言都没有改。`signedIn` 对应原来的「配没配密钥」。 */
const generateContent = vi.fn();
let signedIn = false;
vi.mock('../../services/authService', () => ({
  getAccessToken: () => (signedIn ? 'token' : null),
  fetchAuthed: async () => {
    const { text } = await generateContent();
    return new Response(JSON.stringify({ text }), { status: 200 });
  },
}));

const svc = () => import('../../services/aiSupportService');

beforeEach(() => {
  vi.resetModules();
  generateContent.mockReset();
  signedIn = false;
  (globalThis as any).__TEST_VITE_API_BASE_URL = 'http://backend.test';
  ((import.meta as any).env ??= {}).VITE_API_BASE_URL = 'http://backend.test';
});
afterEach(() => { delete (globalThis as any).__TEST_VITE_API_BASE_URL; });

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
    signedIn = true;
    generateContent.mockResolvedValue({ text: '这是模型的回答。' });
    const r = await (await svc()).getSupportReply('如何报名入学？');
    expect(r.source).toBe('ai');
    expect(r.degraded).toBe(false);
    expect(r.text).toBe('这是模型的回答。');
  });

  it('★ 连不上就落回 FAQ，并且标明这是降级来的', async () => {
    signedIn = true;
    generateContent.mockRejectedValue(new TypeError('Failed to fetch'));
    const r = await (await svc()).getSupportReply('如何报名入学？');
    expect(r.source).toBe('faq');
    expect(r.degraded, '掉下来了却不说，界面上仍写着 AI 在线').toBe(true);
  });

  it('★ 模型回了个空的，同样算降级', async () => {
    signedIn = true;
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

/**
 * C-014 · 模型不答时也得有个头。
 *
 * `getSupportReply` 里的 `generateContent` 没有超时：模型或代理挂住时这个 Promise
 * 永远不落地，`AIServiceChat` 的 `busy` 就一直为真 —— 打字气泡转个不停、发送按钮
 * 永久禁用，用户既拿不到答复也发不了第二句。
 *
 * 合同：超过 SUPPORT_TIMEOUT_MS 就当这次没答上，落回 FAQ 并标明是降级来的
 * （与「连不上」「空回复」同一处理），不假装是 AI 答的。
 */
describe('C-014 · 模型迟迟不答', () => {
  it('★ 超时后落回 FAQ 并标明降级，不会一直挂着', async () => {
    vi.useFakeTimers();
    try {
      signedIn = true;
      generateContent.mockImplementation(() => new Promise(() => {}));   // 永不落地
      const { getSupportReply, SUPPORT_TIMEOUT_MS } = await svc();
      const p = getSupportReply('学费是多少？');
      await vi.advanceTimersByTimeAsync(SUPPORT_TIMEOUT_MS + 10);
      const r = await p;
      expect(r.source).toBe('faq');
      expect(r.degraded).toBe(true);
      expect(r.text.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('☐ 在超时之前答上来：照常算 AI 答的', async () => {
    vi.useFakeTimers();
    try {
      signedIn = true;
      generateContent.mockResolvedValue({ text: '按课程而定，详见招生简章。' });
      const { getSupportReply } = await svc();
      const p = getSupportReply('学费是多少？');
      await vi.advanceTimersByTimeAsync(10);
      const r = await p;
      expect(r).toMatchObject({ source: 'ai', degraded: false });
    } finally {
      vi.useRealTimers();
    }
  });
});
