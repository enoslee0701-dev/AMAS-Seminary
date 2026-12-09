/**
 * 语音房 2.0 · 各聚会形式的内置内容（V-11）。设计文档 §5.4、§5.6、§5.7、附录 C。
 * 纯数据：话题卡、查经问题卡模板、灵修引导步骤。主持放到房间看板上时可以先改再放。
 */

/** 团契破冰话题卡（附录 C 的 10 张 + 补齐到 30 张）。 */
export const TOPIC_CARDS: string[] = [
  '这周最感恩的一件事',
  '最近读到哪一节经文',
  '一首最近常唱的诗歌',
  '这周哪里需要代祷',
  '第一次认识主的经过',
  '最近一次被弟兄姊妹帮助',
  '这周学到的一件新事',
  '想对十年前的自己说什么',
  '最近一次经历神的信实',
  '下周最期待的一件事',
  '对你影响最深的一位属灵长辈',
  '最喜欢的一卷圣经书卷，为什么',
  '最近一次为别人祷告是什么时候',
  '这周哪一刻觉得神离你很近',
  '如果用一个词形容这一周',
  '一个你正在学习的属灵操练',
  '最近一次因为信仰做了不一样的决定',
  '最想为家人祷告的一件事',
  '一个让你得着安慰的应许',
  '这周遇到的一个难处，以及你怎么面对',
  '最近读过、想推荐给大家的一本书',
  '你怎样安排每天读经祷告的时间',
  '教会或小组里你想感谢的一个人',
  '最近一次向别人分享福音的经历',
  '你觉得自己这一年在哪方面成长了',
  '一首对你有特别意义的诗歌，背后的故事',
  '如果可以问耶稣一个问题，你会问什么',
  '最近一次被一段讲道或分享触动',
  '这个月想在哪一方面更靠近神',
  '想请大家一起为你记念的一件事',
];

/** 归纳查经三步的问题卡模板（§5.4）。经文段落由主持填。 */
export const STUDY_TEMPLATE: string[] = [
  '观察：这段经文里有哪些人物、地点、事件？有没有重复出现的词？',
  '观察：作者在这里强调的是什么？前后文怎样连起来？',
  '解释：这段经文对当时的读者是什么意思？',
  '解释：它让我们对神、对人有什么认识？',
  '应用：这段经文要我在这一周做出什么改变？',
  '应用：我可以为这件事怎样祷告？',
];

export interface GuideStep {
  label: string;
  hint: string;
  seconds: number;
}

/** 安静的步骤（名称以「安静」开头）：开始这一步时全员闭麦。其他主持接手时也能从名称认出来。 */
export const isSilentStep = (label: string): boolean => label.startsWith('安静');

export interface GuideTemplate { key: 'morning' | 'lectio' | 'examen'; title: string; steps: GuideStep[]; needsPassage?: boolean }

/** 灵修引导（§5.7）。每一步一个共同计时，到点只提示、不强制。 */
export const DEVOTION_TEMPLATES: GuideTemplate[] = [
  {
    key: 'morning', title: '晨更', needsPassage: true,
    steps: [
      { label: '诗篇朗读', hint: '主持朗读今天的诗篇，大家跟着看。', seconds: 180 },
      { label: '安静', hint: '安静默想刚才读的诗篇。', seconds: 180 },
      { label: '感恩祷告', hint: '愿意的人举手上麦，每人一分钟，为一件事感恩。', seconds: 300 },
      { label: '主祷文', hint: '一起读主祷文：我们在天上的父，愿人都尊你的名为圣……', seconds: 60 },
    ],
  },
  {
    key: 'lectio', title: '默想读经', needsPassage: true,
    steps: [
      { label: '一读', hint: '主持慢慢读一遍经文。', seconds: 120 },
      { label: '安静', hint: '安静默想。哪一个词或短语打动了你？', seconds: 240 },
      { label: '分享一个词', hint: '每人只说一个打动你的词或短语，不解释。', seconds: 180 },
      { label: '二读', hint: '换一个人再读一遍。', seconds: 120 },
      { label: '安静', hint: '安静默想。这段经文在对你说什么？', seconds: 240 },
      { label: '分享回应', hint: '简短说说这段经文对你说了什么。', seconds: 300 },
      { label: '三读', hint: '再读一遍。', seconds: 120 },
      { label: '安静', hint: '安静默想。神邀请你做什么？', seconds: 240 },
      { label: '彼此代祷', hint: '为右手边的弟兄姊妹祷告。', seconds: 300 },
    ],
  },
  {
    key: 'examen', title: '省察祷告',
    steps: [
      { label: '安静 · 感恩', hint: '回想今天值得感谢的事。', seconds: 120 },
      { label: '安静 · 求光照', hint: '求圣灵帮助你诚实地看这一天。', seconds: 120 },
      { label: '安静 · 回顾一天', hint: '从早到晚，神在哪里？你在哪里？', seconds: 120 },
      { label: '安静 · 认罪', hint: '把今天的软弱交给神。', seconds: 120 },
      { label: '安静 · 展望', hint: '为明天求恩典。', seconds: 120 },
    ],
  },
];

/** 看板上每一步存成「名称\n提示」。 */
export function stepToItem(s: GuideStep): string { return `${s.label}\n${s.hint}`; }
export function stepLabel(item: string): string { return item.split('\n')[0]!.trim(); }

/** 晨更 / 默想读经：把主持填的经文放进读经那几步的提示里。 */
export function buildGuide(t: GuideTemplate, passage: string): { items: string[]; seconds: number[] } {
  const p = passage.trim();
  const steps = t.steps.map(s => (p && /读|诗篇/.test(s.label) ? { ...s, hint: `${s.hint}\n${p}` } : s));
  return { items: steps.map(stepToItem), seconds: steps.map(s => s.seconds) };
}

/** 主持自定义灵修步骤（V-15，§5.7 P1）。 */
export const CUSTOM_STEP_MINUTES = [0, 1, 2, 3, 5, 10, 15] as const;
export const CUSTOM_STEPS_MAX = 12;
export const CUSTOM_LABEL_MAX = 20;
export interface CustomStep { label: string; minutes: number }
export const CUSTOM_STEPS_DEFAULT: CustomStep[] = [
  { label: '安静', minutes: 3 },
  { label: '读经', minutes: 5 },
  { label: '彼此代祷', minutes: 5 },
];

/** 自定义步骤 → 看板内容。名称去首尾空白、截到 20 字；空名称的步骤丢掉；一步都没有或超过 12 步 → null。 */
export function buildCustomGuide(steps: readonly CustomStep[]): { items: string[]; seconds: number[] } | null {
  const clean = steps
    .map(s => ({ label: [...s.label.replace(/\s+/g, ' ').trim()].slice(0, CUSTOM_LABEL_MAX).join(''), minutes: s.minutes }))
    .filter(s => s.label);
  if (!clean.length || clean.length > CUSTOM_STEPS_MAX) return null;
  return { items: clean.map(s => s.label), seconds: clean.map(s => Math.max(0, Math.round(s.minutes * 60))) };
}
