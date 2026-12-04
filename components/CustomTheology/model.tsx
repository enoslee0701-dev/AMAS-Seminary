import React from 'react';
import { Course } from '../../types';

/** 定制化神学的题目、维度、事奉岗位与它们的计分规则。 */

// ============================================================
// 九维模型
// ============================================================

export type DimKey =
  | 'bible' | 'hermeneutics' | 'theology' | 'gospel' | 'life'
  | 'church' | 'ministry' | 'apologetics' | 'mission';

export interface DimMeta {
  key: DimKey;
  label: string;
  /** 按分数段的评估语：<45 / 45-64 / 65-79 / >=80 */
  bands: [string, string, string, string];
  training: string[];
  practice: string;
  check: string;
  courseIds: string[];
  weeks: number;
}

export const DIMS: DimMeta[] = [
  {
    key: 'bible', label: '圣经基础',
    bands: [
      '圣经整体框架尚未建立，书卷之间的关联还比较模糊',
      '熟悉部分书卷，但新旧约整体脉络与救恩主线需要补齐',
      '有整卷圣经的框架感，个别书卷的背景与结构可再深化',
      '圣经整体脉络清晰，具备向他人讲解救恩主线的能力',
    ],
    training: ['新旧约整体脉络', '救恩历史主线', '书卷背景与结构'],
    practice: '用 15 分钟向一位弟兄姊妹讲一遍“创造—堕落—救赎—新造”的圣经主线',
    check: '能不看笔记说出主线四阶段，并各举一卷代表书卷',
    courseIds: ['c_bible_intro', 'c_1cor'], weeks: 4,
  },
  {
    key: 'hermeneutics', label: '解经能力',
    bands: [
      '读经以感动式理解为主，还没有建立观察—解释—应用的习惯',
      '知道要看上下文，但解释常被跳过、直接进入应用',
      '具备基本释经流程，对历史背景与文体的把握可再加强',
      '能独立完成规范的释经，并检验应用是否出于经文原意',
    ],
    training: ['经文观察', '上下文判断', '历史背景', '中心思想提炼', '从解释到应用'],
    practice: '独立完成马可福音 2:1–12 的解经笔记（观察→解释→中心思想→应用）',
    check: '中心思想一句话成文，应用直接源于该中心思想而非联想',
    courseIds: ['c_dr_marking', 'c_bible_intro'], weeks: 3,
  },
  {
    key: 'theology', label: '系统神学',
    bands: [
      '教义认识零散，一些基要真理的表述还不准确',
      '知道主要教义名词，但彼此之间缺少整体框架',
      '有基本教义框架，个别领域（如教会论/末世论）待补强',
      '教义框架完整，能分辨表述的细微偏差并作教导',
    ],
    training: ['神论与基督论', '救恩论要点', '教义整体框架'],
    practice: '用自己的话写下“三位一体”的正确表述，并列出两种常见错误说法',
    check: '表述包含“一体、三位格、同质同权同荣”，且能指出错误说法错在哪里',
    courseIds: ['c_lay_systematic'], weeks: 4,
  },
  {
    key: 'gospel', label: '福音根基',
    bands: [
      '对救恩的确据还不稳固，恩典与行为的关系易混淆',
      '明白因信称义的说法，但在具体处境中应用得不稳定',
      '福音核心认识较清楚，可加强向他人解释的能力',
      '福音根基扎实，能在牧养处境中准确运用恩典的真理',
    ],
    training: ['因信称义', '恩典与成圣', '福音与日常生活'],
    practice: '向一位初信者（或模拟对象）解释“为什么称义不是靠行为”',
    check: '解释中包含基督的义、信心的领受，且未落入“廉价恩典”或“靠行为”两个极端',
    courseIds: ['c_romans', 'c_basics'], weeks: 3,
  },
  {
    key: 'life', label: '属灵生命',
    bands: [
      '灵修节奏尚未建立，需要从最小可行的习惯开始',
      '想坚持但常中断，属灵供应主要依赖聚会',
      '有稳定的读经祷告习惯，可加入省察与操练的深度',
      '灵修稳定且有属灵纪律，能带动身边的人',
    ],
    training: ['祷告操练', '读经计划', '属灵纪律与品格'],
    practice: '连续 14 天执行“读经 15 分钟 + 祷告 10 分钟”，记录中断原因',
    check: '两周内完成 ≥11 天，并能说出自己最容易中断的一个原因及对策',
    courseIds: ['c_prayer', 'c_assurance'], weeks: 3,
  },
  {
    key: 'church', label: '教会生活',
    bands: [
      '教会观还比较薄弱，对肢体生活的委身需要建立',
      '稳定聚会，但对教会的本质与秩序理解有限',
      '看重教会生活，对圣礼与权柄的认识可再深化',
      '教会观清楚，能在服事中维护合一与秩序',
    ],
    training: ['教会论基础', '崇拜与圣礼', '肢体生活与权柄'],
    practice: '整理一份“我教会的崇拜流程”，标注每个环节的圣经依据',
    check: '至少为 4 个环节写出对应经文与意义',
    courseIds: ['c_worship_order', 'c_church_ops'], weeks: 3,
  },
  {
    key: 'ministry', label: '事奉能力',
    bands: [
      '尚未进入固定服事，可从跟随与配搭开始',
      '有事务性服事经验，带领与教导还较少',
      '有带领经验，方法上依赖直觉，需系统化',
      '能稳定带领并培育他人，具备复制门训的能力',
    ],
    training: ['小组带领', '门徒训练', '讲道预备入门'],
    practice: '预备一篇 10 分钟信息（或一次小组带领案），列出目标、结构与应用',
    check: '信息有一个清晰中心；小组案含破冰、讨论题与牧养跟进点',
    courseIds: ['c_smallgroup', 'c_disciple', 'c_evangelism'], weeks: 4,
  },
  {
    key: 'apologetics', label: '护教分辨',
    bands: [
      '对错误教导的辨别主要凭感觉，缺少判断依据',
      '有警觉心，但说不清错谬错在哪里',
      '能依据教义判断常见异端，沟通方式可再牧养化',
      '判断准确且能温和坚定地帮助被影响的人',
    ],
    training: ['正统信仰要点', '异端识别原则', '牧养式沟通'],
    practice: '写下面对“耶稣是受造物”说法的三步回应：真理澄清→经文依据→关怀引导',
    check: '回应既指出错误（亚流主义），又保持挽回的语气而非辩论',
    courseIds: ['c_warfare', 'c_china_cults', 'c_dr_jude'], weeks: 3,
  },
  {
    key: 'mission', label: '宣教使命',
    bands: [
      '宣教还停留在概念，与个人生活尚未连接',
      '有感动但缺少参与路径，不知从何做起',
      '在职场/家庭中有见证意识，可扩展跨文化视野',
      '持续参与或支持宣教，理解处境化的分寸',
    ],
    training: ['大使命根基', '处境化原则', '职场与家庭见证'],
    practice: '为一位未信的家人/同事写一份具体的祷告与接触计划',
    check: '计划包含固定祷告时间、一次自然的福音性交谈设想',
    courseIds: ['c_contextual', 'c_evangelism'], weeks: 3,
  },
];

export const bandText = (d: DimMeta, score: number) =>
  d.bands[score < 45 ? 0 : score < 65 ? 1 : score < 80 ? 2 : 3];

// ============================================================
// 学习反哺（Phase 4 闭环）：完成课程 → 提升对应维度
// ============================================================

export const COURSE_DIM_MAP: Record<string, DimKey[]> = {
  c_bible_intro: ['bible'], c_1cor: ['bible'], c_john: ['bible'], c_matthew: ['bible'],
  c_acts: ['bible'], c_hebrews: ['bible'], c_2cor: ['bible'], c_revelation: ['bible'],
  c_dr_mark: ['bible'], c_dr_luke: ['bible'], c_dr_galatians: ['bible'], c_dr_colossians: ['bible'],
  c_dr_philippians: ['bible'], c_dr_philemon: ['bible'], c_1tim: ['bible'], c_2tim: ['bible'], c_titus: ['bible'], c_1thess: ['bible'], c_2thess: ['bible'],
  c_1pet: ['bible'], c_2pet: ['bible'], c_1john: ['bible'], c_2john: ['bible'], c_3john: ['bible'], c_dr_james: ['bible'], c_dr_jude: ['apologetics'],
  c_dr_genesis: ['bible'],
  c_ephesians: ['gospel'], c_romans: ['gospel'], c_assurance: ['gospel', 'life'],
  c_dr_marking: ['hermeneutics'], c_greek: ['hermeneutics'],
  c_lay_systematic: ['theology'], c_dr_reformed: ['theology'],
  c_basics: ['life', 'gospel'], c_prayer: ['life'],
  c_worship_order: ['church'], c_church_ops: ['church'],
  c_disciple: ['ministry'], c_smallgroup: ['ministry'], c_newbeliever: ['ministry'],
  c_counseling: ['ministry'], c_healing_word: ['ministry'], c_healing_inner: ['ministry'],
  c_judges: ['bible'], c_bible_geography: ['bible'], c_evangelical_core: ['theology', 'gospel'], c_christian_education: ['ministry'],
  c_china_theology: ['theology'], c_ethics: ['theology', 'life'], c_worldview: ['apologetics'], c_comparative_religion: ['apologetics'],
  c_islam: ['apologetics', 'mission'], c_china_cults: ['apologetics'], c_homiletics: ['hermeneutics', 'ministry'], c_preaching_practicum: ['ministry'],
  c_worship_studies: ['church'], c_sunday_school: ['ministry'], c_israel_culture: ['bible'], c_world_church_history: ['church'],
  c_china_church_history: ['church'], c_hebrew: ['hermeneutics'], c_ai_ministry: ['ministry'], c_newbeliever_material: ['ministry'],
  c_evangelism: ['mission', 'ministry'], c_contextual: ['mission'],
  c_warfare: ['apologetics'],
};

/** 每门完成课程给映射维度 +4，单维度学习加成上限 +12。 */
export function learningBoost(courses: Course[]): { boost: Record<DimKey, number>; count: number } {
  const boost = {} as Record<DimKey, number>;
  for (const d of DIMS) boost[d.key] = 0;
  let count = 0;
  for (const c of courses) {
    const done = c.progress >= 100 || (c.totalLessons > 0 && c.completedLessons >= c.totalLessons);
    if (!done) continue;
    const dims = COURSE_DIM_MAP[c.id];
    if (!dims) continue;
    count++;
    for (const k of dims) boost[k] = Math.min(12, boost[k] + 4);
  }
  return { boost, count };
}

// ============================================================
// 处境库
// ============================================================

export interface Scenario {
  id: string; label: string; theme: string;
  learn: string[]; courseIds: string[]; boost: DimKey;
}
export const SCENARIOS: Scenario[] = [
  {
    id: 'cult', label: '身边有人接触了异端/极端教导', theme: '如何分辨错误教导并挽回人',
    learn: ['福音核心与正统基督论', '异端识别原则', '与被影响者的沟通方式'],
    courseIds: ['c_warfare', 'c_dr_jude', 'c_lay_systematic'], boost: 'apologetics',
  },
  {
    id: 'preach', label: '需要讲道/带查经，预备很吃力', theme: '从经文到信息的预备流程',
    learn: ['释经基础流程', '中心思想提炼', '信息结构与应用'],
    courseIds: ['c_dr_marking', 'c_evangelism'], boost: 'hermeneutics',
  },
  {
    id: 'care', label: '正在关怀陪伴软弱/受伤的肢体', theme: '牧养关怀与医治事工',
    learn: ['倾听与协谈基础', '内在医治原则', '以福音施行安慰'],
    // 这里原本还有 'c_healing'。它是 RETIRED_COURSE_IDS 之一 —— 那门旧的合并课程
    // 已按主题拆分，App 与 Portal 两侧目录都不再有它，因此它是一个指向不存在课程的
    // **可导航引用**（下方 courseIds 会渲染成 onCourseClick 按钮）。
    // 移除它不改变用户看到的内容：courseById 找不到时本来就被 filter(Boolean) 丢掉。
    // 拆分后的 c_healing_word / c_healing_inner 都在正式目录里，但**哪一门该进这条推荐
    // 属产品判断**，不是迁移或重构能替产品定的（DB-6 裁定 4 个 retired id 一律
    // NONE FORMALLY KNOWN，禁止按名称相近回填）。待 Product Owner 决定。
    // 主题本身没有丢：theme 与 learn 中的「医治」文案是纯文本，予以保留。
    courseIds: ['c_counseling'], boost: 'ministry',
  },
  {
    id: 'newb', label: '正在带初信者/慕道朋友', theme: '初信栽培与门徒之路',
    learn: ['救恩确据', '新信徒跟进要点', '门训第一步'],
    courseIds: ['c_newbeliever', 'c_disciple'], boost: 'ministry',
  },
  {
    id: 'dry', label: '自己灵里干渴、动力不足', theme: '重建与神的亲密关系',
    learn: ['祷告与灵修的节奏', '确据与恩典', '属灵纪律'],
    courseIds: ['c_prayer', 'c_assurance'], boost: 'life',
  },
];

// ============================================================
// 评估题库（背景 + 核心五维阶梯 + 单题四维）
// ============================================================

export interface QOption { text: string; score?: number; tier?: number; focus?: DimKey; years?: number; scenario?: string }
export interface Question {
  id: string;
  dim?: DimKey;
  level?: 1 | 2 | 3;
  text: string;
  options: QOption[];
}

export const BG_QUESTIONS: Question[] = [
  {
    id: 'bg_role',
    text: '为了给你设计合适的装备路径，我想先认识你：你目前在教会中的角色更接近哪一种？',
    options: [
      { text: '慕道 / 初信不久', tier: 0 },
      { text: '稳定聚会的信徒', tier: 1 },
      { text: '服事同工 / 小组长', tier: 2 },
      { text: '传道人 / 牧者', tier: 3 },
    ],
  },
  {
    id: 'bg_years',
    text: '你信主大约多久了？',
    options: [
      { text: '两年以内', years: 1 },
      { text: '2 – 5 年', years: 3 },
      { text: '5 – 10 年', years: 7 },
      { text: '十年以上', years: 12 },
    ],
  },
  {
    id: 'bg_training',
    text: '你之前接受过神学装备吗？',
    options: [
      { text: '还没有系统学习过', tier: 0 },
      { text: '零散听过一些课程或讲座', tier: 1 },
      { text: '读过部分神学课程（函授/在线）', tier: 2 },
      { text: '完成过神学院课程', tier: 3 },
    ],
  },
  {
    id: 'bg_need',
    text: '目前你最想优先突破的是哪个方面？（这会成为你装备路径的第一站）',
    options: [
      { text: '更系统地认识圣经与解经', focus: 'hermeneutics' },
      { text: '打稳神学与福音根基', focus: 'gospel' },
      { text: '生命与灵修的成长', focus: 'life' },
      { text: '带领与服事的装备', focus: 'ministry' },
    ],
  },
  {
    id: 'bg_scenario',
    text: '最近有没有正在面对的真实处境？（我会为它生成一个当前装备任务）',
    options: [
      ...SCENARIOS.slice(0, 3).map(s => ({ text: s.label, scenario: s.id })),
      { text: '暂时没有特别的处境', scenario: 'none' },
    ],
  },
  {
    id: 'bg_scenario2',
    text: '这些呢？有符合的吗？',
    options: [
      ...SCENARIOS.slice(3).map(s => ({ text: s.label, scenario: s.id })),
      { text: '都没有，继续吧', scenario: 'none' },
    ],
  },
];

export const LADDER: Record<string, Question[]> = {
  bible: [
    {
      id: 'bible1', dim: 'bible', level: 1,
      text: '先聊聊圣经阅读：下面哪句更接近你现在的状态？',
      options: [
        { text: '还没有通读过圣经，读经比较随机', score: 32 },
        { text: '常读新约，旧约很多卷还不熟悉', score: 50 },
        { text: '通读过一遍，大致知道各卷讲什么', score: 68 },
        { text: '多次通读，熟悉多数书卷的主题', score: 82 },
      ],
    },
    {
      id: 'bible2', dim: 'bible', level: 2,
      text: '“士师记反映的属灵光景”更接近下面哪种概括？',
      options: [
        { text: '以色列人在旷野漂流四十年', score: 40 },
        { text: '各人任意而行，离弃神又蒙拯救的循环', score: 85 },
        { text: '被掳到巴比伦后的归回重建', score: 42 },
        { text: '说不上来，这卷书我不熟', score: 38 },
      ],
    },
    {
      id: 'bible3', dim: 'bible', level: 3,
      text: '如果请你向同工讲清楚“整本圣经的救恩主线”（创造—堕落—救赎—新造），你有多大把握？',
      options: [
        { text: '能讲个大概，衔接不够清楚', score: 66 },
        { text: '能完整讲出主线并举出书卷例证', score: 84 },
        { text: '能自如教导，并处理主线中的难点（如律法与恩典）', score: 95 },
        { text: '这个层面还没试过', score: 58 },
      ],
    },
  ],
  hermeneutics: [
    {
      id: 'herm1', dim: 'hermeneutics', level: 1,
      text: '读到一段不容易明白的经文时，你通常会怎么做？',
      options: [
        { text: '跳过去，或凭感动理解', score: 30 },
        { text: '直接找一个应用点套在自己身上', score: 45 },
        { text: '先看上下文，再想它对我的意义', score: 68 },
        { text: '查上下文和背景，先弄清原意再应用', score: 84 },
      ],
    },
    {
      id: 'herm2', dim: 'hermeneutics', level: 2,
      text: '腓立比书 4:13“我靠着那加给我力量的，凡事都能做”。结合上下文，这节经文的原意更接近？',
      options: [
        { text: '信徒靠主可以达成任何目标', score: 35 },
        { text: '无论丰富或缺乏，都能靠主知足', score: 90 },
        { text: '为主做工时会有超自然能力', score: 45 },
        { text: '不确定，需要查一下上下文', score: 55 },
      ],
    },
    {
      id: 'herm3', dim: 'hermeneutics', level: 3,
      text: '预备一篇信息时，从经文到讲章，你的流程更接近哪一种？',
      options: [
        { text: '先定主题，再找配合主题的经文', score: 48 },
        { text: '读几遍经文，把感动整理成三点', score: 60 },
        { text: '观察—解释—应用，逐步推出中心思想', score: 82 },
        { text: '完整释经流程，并检验应用是否出于原意', score: 94 },
      ],
    },
  ],
  theology: [
    {
      id: 'theo1', dim: 'theology', level: 1,
      text: '关于“三位一体”，下面哪句表述是正确的？',
      options: [
        { text: '父、子、圣灵是同一位神的三种不同形态', score: 35 },
        { text: '父是真神，子和圣灵是被造的', score: 22 },
        { text: '一位神，三个位格，同质、同权、同荣', score: 84 },
        { text: '说不准，这个问题我还不太清楚', score: 40 },
      ],
    },
    {
      id: 'theo2', dim: 'theology', level: 2,
      text: '“耶稣是完全的神，也是完全的人。”这个真理为什么对救恩重要？',
      options: [
        { text: '因为这样祂才能行神迹', score: 45 },
        { text: '作为人才能代替人受死，作为神其救赎才有无限功效', score: 92 },
        { text: '主要是为了给我们做道德榜样', score: 40 },
        { text: '知道这个说法，但说不出为什么重要', score: 52 },
      ],
    },
    {
      id: 'theo3', dim: 'theology', level: 3,
      text: '有同工问：“成圣既然是神的工作，那我努力还有什么意义？”你会怎样回应？',
      options: [
        { text: '努力没有意义，完全交托就好', score: 40 },
        { text: '神的恩典是根基，我们在恩典中殷勤回应（腓2:12-13）', score: 93 },
        { text: '成圣主要还是靠自己的操练', score: 38 },
        { text: '这个问题我还回答不好', score: 55 },
      ],
    },
  ],
  gospel: [
    {
      id: 'gos1', dim: 'gospel', level: 1,
      text: '“人怎样才能在神面前称义？”你的回答是：',
      options: [
        { text: '尽力行善、好行为多过坏行为', score: 25 },
        { text: '唯独借着信心，领受基督的义', score: 84 },
        { text: '信心加上足够的善行', score: 45 },
        { text: '不太确定', score: 38 },
      ],
    },
    {
      id: 'gos2', dim: 'gospel', level: 2,
      text: '一位信徒因跌倒犯罪，觉得“神已经不爱我了，大概失去救恩了”。你会怎样帮助他？',
      options: [
        { text: '劝他多做好事、多服事来弥补', score: 30 },
        { text: '安慰他别想太多，神不会计较', score: 45 },
        { text: '带他回到福音：称义在乎基督，引导认罪悔改并确信恩典', score: 92 },
        { text: '我也不确定该怎么回应', score: 50 },
      ],
    },
    {
      id: 'gos3', dim: 'gospel', level: 3,
      text: '向一位初信者解释“因信称义”，你会从哪里讲起？',
      options: [
        { text: '直接背诵罗马书的相关经文给他听', score: 58 },
        { text: '从人的罪与神的义讲起，再到基督代赎与信心领受', score: 93 },
        { text: '告诉他只要祷告了就没问题', score: 35 },
        { text: '还没有把握向别人解释', score: 52 },
      ],
    },
  ],
  ministry: [
    {
      id: 'min1', dim: 'ministry', level: 1,
      text: '在服事参与上，你现在的情况是？',
      options: [
        { text: '还没有参与服事', score: 32 },
        { text: '偶尔帮忙做事务性服事', score: 50 },
        { text: '有固定服事岗位', score: 68 },
        { text: '带领他人（小组/门训/教导）', score: 82 },
      ],
    },
    {
      id: 'min2', dim: 'ministry', level: 2,
      text: '小组讨论时有人长期沉默，另一人总是抢话。你会怎么处理？',
      options: [
        { text: '顺其自然，不刻意处理', score: 42 },
        { text: '公开提醒抢话的人少说一点', score: 48 },
        { text: '设计轮流分享的环节，会后单独关心两个人', score: 90 },
        { text: '我没带过小组，不确定', score: 40 },
      ],
    },
    {
      id: 'min3', dim: 'ministry', level: 3,
      text: '如果要带一位初信者开始门徒训练，你会怎么开始？',
      options: [
        { text: '先让他多参加聚会，慢慢就会成长', score: 48 },
        { text: '给他一本书或课程让他自己学', score: 55 },
        { text: '定期见面，从救恩确据和读经祷告开始陪伴', score: 85 },
        { text: '有一套自己实践过的门训路径，并按他的情况调整', score: 95 },
      ],
    },
  ],
};

export const SINGLE_QUESTIONS: Question[] = [
  {
    id: 'life_q', dim: 'life',
    text: '过去一个月，你的灵修生活更接近哪种状态？',
    options: [
      { text: '几乎没有固定的读经祷告', score: 30 },
      { text: '想坚持但常中断，主要靠聚会', score: 50 },
      { text: '大部分日子有读经或祷告', score: 72 },
      { text: '有稳定节奏，也操练省察与顺服', score: 90 },
    ],
  },
  {
    id: 'church_q', dim: 'church',
    text: '关于教会，你更认同哪种理解？',
    options: [
      { text: '教会主要是听道和聚会的场所', score: 42 },
      { text: '信仰是个人的事，教会可有可无', score: 22 },
      { text: '教会是基督的身体，信徒彼此连结、一同事奉', score: 86 },
      { text: '没认真想过这个问题', score: 36 },
    ],
  },
  {
    id: 'apolo_q', dim: 'apologetics',
    text: '有人对你说：“耶稣是神造的第一个受造物。”你会如何判断和回应？',
    options: [
      { text: '听起来有道理，说不出问题在哪', score: 26 },
      { text: '感觉不对，但讲不清楚为什么', score: 46 },
      { text: '能指出这违背“子与父同质”的正统信仰（亚流主义翻版）', score: 86 },
      { text: '不但能判断，还能顾及对方感受、以挽回为目标去谈', score: 95 },
    ],
  },
  {
    id: 'mission_q', dim: 'mission',
    text: '关于宣教与使命，你更接近哪种状态？',
    options: [
      { text: '觉得那是宣教士的事，与我关系不大', score: 30 },
      { text: '有感动，但不知道自己能做什么', score: 52 },
      { text: '在职场/家庭中有意识地作见证', score: 74 },
      { text: '持续参与或支持宣教，理解处境化的重要性', score: 90 },
    ],
  },
];

// ============================================================
// [LEGACY] 恩赐辨识（A04）+ 事奉匹配（A05）—— 已由 Christian Profile 取代，
// 不再参与当前评分与推荐；保留仅为读取历史档案数据。迁移见 Phase 0 第 2 项。
// ============================================================

export type GiftKey =
  | 'teaching' | 'shepherding' | 'evangelism' | 'leadership'
  | 'serving' | 'encouragement' | 'mercy' | 'discernment';

export interface GiftMeta { key: GiftKey; label: string; desc: string }

export const GIFTS: GiftMeta[] = [
  { key: 'teaching', label: '教导', desc: '把真理讲清楚，帮助他人明白并成长' },
  { key: 'shepherding', label: '牧养关怀', desc: '长期看顾、陪伴并带领他人生命成长' },
  { key: 'evangelism', label: '传福音', desc: '乐于并善于向未信者传讲基督' },
  { key: 'leadership', label: '带领治理', desc: '设立方向、组织人手、推动事工前进' },
  { key: 'serving', label: '服事帮补', desc: '乐意在实际事务上支持并成全他人' },
  { key: 'encouragement', label: '劝勉鼓励', desc: '用合宜的话语坚固灰心与软弱的人' },
  { key: 'mercy', label: '怜悯', desc: '对受苦的人有恒久的同情与实际行动' },
  { key: 'discernment', label: '分辨', desc: '对教导与灵界事物有敏锐的判断力' },
];

export const GIFT_LABEL: Record<GiftKey, string> = Object.fromEntries(GIFTS.map(g => [g.key, g.label])) as Record<GiftKey, string>;

export interface GiftQ {
  id: string;
  text: string;
  behavior?: boolean;
  options: { text: string; g?: Partial<Record<GiftKey, number>>; b?: number }[];
}

export const GIFT_QUESTIONS: GiftQ[] = [
  {
    id: 'g1',
    text: '教会临时需要有人向大家讲解一段圣经，你的真实反应是？',
    options: [
      { text: '很愿意，讲解真理让我有活力', g: { teaching: 90 } },
      { text: '可以讲，但更希望提前准备', g: { teaching: 68 } },
      { text: '宁愿把机会让给别人，我做配合', g: { teaching: 35, serving: 62 } },
      { text: '会紧张回避这类场合', g: { teaching: 22 } },
    ],
  },
  {
    id: 'g2',
    text: '一位肢体连续几周状态低落，你更可能：',
    options: [
      { text: '主动约他见面，持续跟进他的光景', g: { shepherding: 90 } },
      { text: '发信息为他打气、分享安慰的经文', g: { encouragement: 82 } },
      { text: '默默为他祷告，观察合适时机', g: { shepherding: 55, mercy: 55 } },
      { text: '告诉小组长或传道人来处理', g: { shepherding: 32 } },
    ],
  },
  {
    id: 'g3',
    text: '和未信的朋友相处时，你：',
    options: [
      { text: '常能自然把话题引到信仰并分享福音', g: { evangelism: 92 } },
      { text: '有负担，但常不知道怎么开口', g: { evangelism: 55 } },
      { text: '更愿意邀请他们来教会，由别人来讲', g: { evangelism: 42, serving: 55 } },
      { text: '很少想到向他们传福音', g: { evangelism: 25 } },
    ],
  },
  {
    id: 'g4',
    text: '一项事工缺乏计划、人手混乱时，你：',
    options: [
      { text: '会自然地站出来分工、定计划、推进', g: { leadership: 92 } },
      { text: '心里有想法，但等别人先开口', g: { leadership: 58 } },
      { text: '愿意听安排，把交给我的部分做好', g: { serving: 78, leadership: 35 } },
      { text: '倾向回避混乱的场面', g: { leadership: 25 } },
    ],
  },
  {
    id: 'g5',
    text: '聚会结束后，最常见的情况是：',
    options: [
      { text: '我留下收拾、搬桌椅，做实际的事', g: { serving: 90 } },
      { text: '我在和灰心的人谈话、鼓励他', g: { encouragement: 85 } },
      { text: '我在和人讨论今天信息的经文', g: { teaching: 72, discernment: 55 } },
      { text: '我通常聚会完就离开', g: { serving: 30 } },
    ],
  },
  {
    id: 'g6',
    text: '听到一个新颖但似乎不太对劲的教导时，你：',
    options: [
      { text: '能较快指出它与圣经不符之处', g: { discernment: 92 } },
      { text: '感觉不安，会去查考求证', g: { discernment: 72 } },
      { text: '不太确定，看带领人怎么说', g: { discernment: 40 } },
      { text: '一般不会注意到问题', g: { discernment: 22 } },
    ],
  },
  {
    id: 'g7',
    text: '面对生活困难中的人（疾病、贫困、丧亲），你：',
    options: [
      { text: '会长期实际地陪伴与帮补，不觉得负担', g: { mercy: 92 } },
      { text: '会参与探访，但持久投入有难度', g: { mercy: 62 } },
      { text: '更愿意在金钱物资上支持', g: { mercy: 50, serving: 58 } },
      { text: '不太知道如何面对这类处境', g: { mercy: 30 } },
    ],
  },
  {
    id: 'g8',
    text: '别人对你的评价更接近哪种？',
    options: [
      { text: '“听你讲解圣经很容易明白”', g: { teaching: 85 } },
      { text: '“和你聊完总觉得被鼓励”', g: { encouragement: 85 } },
      { text: '“你把事情组织得很有条理”', g: { leadership: 82 } },
      { text: '“你总在别人看不见的地方默默做事”', g: { serving: 85 } },
    ],
  },
  {
    id: 'g9',
    text: '如果只能选一样长期投入，你最被吸引的是：',
    options: [
      { text: '系统教导圣经/带查经', g: { teaching: 82 } },
      { text: '一对一门训与生命陪伴', g: { shepherding: 85 } },
      { text: '向未得之民传福音/宣教', g: { evangelism: 85 } },
      { text: '筹划并带领一项事工', g: { leadership: 82 } },
    ],
  },
  {
    id: 'g10',
    text: '在团队里长期让你“最有活力”的时刻是：',
    options: [
      { text: '看到人明白真理眼睛发亮时', g: { teaching: 80 } },
      { text: '看到软弱的人重新站起来时', g: { shepherding: 72, encouragement: 72 } },
      { text: '看到事情从混乱变得有序时', g: { leadership: 78 } },
      { text: '看到实际需要被满足时', g: { serving: 76, mercy: 62 } },
    ],
  },
  {
    id: 'g11', behavior: true,
    text: '【情境】小组里一位初信者说：“我最近读经完全读不下去。”当场你会怎么回应？',
    options: [
      { text: '“没关系，很多人都这样”，然后转开话题', b: 30 },
      { text: '给他一份读经计划，让他照着做', b: 55 },
      { text: '先了解他卡在哪里，再一起定一个很小的开始', b: 90 },
      { text: '让他去问传道人', b: 40 },
    ],
  },
  {
    id: 'g12', behavior: true,
    text: '【情境】教会请你负责一场布道会的跟进工作，你的第一步是？',
    options: [
      { text: '等名单来了再说', b: 30 },
      { text: '先设计好跟进流程与分工，再招募同工', b: 90 },
      { text: '自己一个人挨个联系', b: 55 },
      { text: '把名单转给各小组长', b: 45 },
    ],
  },
];

export interface GiftsResult {
  scores: Record<GiftKey, number>;
  behavior: number;
  completedAt: string;
}

export interface ServiceEntry { gift: string; role: string; note: string; at: string }
export interface Application { role: string; at: string }

export interface MinistryRole { name: string; weights: Partial<Record<GiftKey, number>>; desc: string }
export const MINISTRY_ROLES: MinistryRole[] = [
  { name: '小组带领', weights: { leadership: 0.4, shepherding: 0.3, teaching: 0.3 }, desc: '组织并牧养一个小组' },
  { name: '门训陪伴', weights: { shepherding: 0.4, encouragement: 0.3, teaching: 0.3 }, desc: '一对一带领初信者成长' },
  { name: '主日学教师', weights: { teaching: 0.5, discernment: 0.25, leadership: 0.25 }, desc: '系统教导圣经与要理' },
  { name: '关怀探访', weights: { mercy: 0.5, shepherding: 0.3, serving: 0.2 }, desc: '看望病患、软弱与有需要的人' },
  { name: '福音外展', weights: { evangelism: 0.6, encouragement: 0.2, serving: 0.2 }, desc: '向社区与朋友传讲福音' },
  { name: '后勤服事', weights: { serving: 0.6, mercy: 0.2, leadership: 0.2 }, desc: '接待、行政、场地等实际支持' },
];

export const giftMatches = (g: GiftsResult) =>
  MINISTRY_ROLES.map(r => ({
    ...r,
    pct: Math.round(
      Object.entries(r.weights).reduce((t, [k, w]) => t + (g.scores[k as GiftKey] ?? 50) * (w as number), 0),
    ),
  })).sort((a, b) => b.pct - a.pct);
