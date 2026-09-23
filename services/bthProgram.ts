// AMAS 神学学士（B.Th）培养方案 ——《AMAS 课程总表 V1.0》，2026-09-23 Enos 逐项口头确认。
//
// 这份表是学院**已批准的正式学分表**：在它之前，逐课学分一直是「未经批准不得填写」的状态
// （amas-web 的 course_catalog 有数据库闸门，学生手册写明不编造、不推算、不显示各课学分）。
// V1.0 只覆盖学士层；硕士与博士的逐课学分仍未批准，`services/catalog.ts` 里保持 undefined。
//
// 32 项 · 77 学分 = 课程 27 门 70 学分 + 实践训练 5 项 7 学分。
//
// 与课程目录的分工：
//   · `services/catalog.ts` 说「这门课属不属于学院」（68 门，7 大类，跨 B.Th / M.Div / D.Min）
//   · 本文件说「学士要修什么、各几学分」（27 门 + 5 项训练，按方案自己的 5 个种类组织）
// 两者靠 `courseId` 对账，一致性由 tests/services/bthProgram.test.ts 钉住。

import { OFFICIAL_CATALOG, catalogById } from './catalog';
import { AcademicLevel } from '../types';

/** 培养方案自己的种类（V1.0 的「种类」列），与课程目录的 7 大类是两套分法，互不替代。 */
export type BthAreaKey = 'bible' | 'foundation' | 'ministry' | 'heritage' | 'practicum';

export interface BthArea {
  key: BthAreaKey;
  label: string;
}

export const BTH_AREAS: BthArea[] = [
  { key: 'bible', label: '圣经与书卷' },
  { key: 'foundation', label: '信仰基础与生命' },
  { key: 'ministry', label: '事奉与使命' },
  { key: 'heritage', label: '历史、文化与传统' },
  { key: 'practicum', label: '实践训练' },
];

export interface BthRequirement {
  /** V1.0 表里的序号 1–32，保持原编号以便跟纸面表逐条核对。 */
  seq: number;
  title: string;
  credits: number;
  area: BthAreaKey;
  /** V1.0 的「核心点」列。 */
  focus: string;
  /**
   * 对应的正式课程 id（`services/catalog.ts`）。
   * 5 项实践训练没有对应课程 —— 它们是训练要求，不是课程，所以不进课程目录。
   */
  courseId?: string;
}

export const BTH_REQUIREMENTS: BthRequirement[] = [
  // ---------- 圣经与书卷 12 门 34 学分 ----------
  { seq: 1, title: '圣经综合概观', credits: 3, area: 'bible', courseId: 'c_bible_intro', focus: '整本圣经、正典、救赎历史与读经全景。' },
  { seq: 2, title: '创世记', credits: 3, area: 'bible', courseId: 'c_dr_genesis', focus: '创造、罪、圣约、应许与救赎开端。' },
  { seq: 3, title: '旧约救赎预表神学', credits: 3, area: 'bible', courseId: 'c_ot_typology', focus: '在经文与救赎历史中严谨认识预表及其指向。' },
  { seq: 4, title: '四福音概论', credits: 4, area: 'bible', courseId: 'c_gospels_intro', focus: '四福音的整体脉络、基督见证与比较阅读。' },
  { seq: 5, title: '马太福音', credits: 3, area: 'bible', courseId: 'c_matthew', focus: '天国、门徒、教会与大使命。' },
  { seq: 6, title: '使徒行传', credits: 3, area: 'bible', courseId: 'c_acts', focus: '圣灵、教会诞生、宣教扩展与跨文化福音。' },
  { seq: 7, title: '罗马书', credits: 3, area: 'bible', courseId: 'c_romans', focus: '福音、称义、成圣、圣灵与救恩生活。' },
  { seq: 8, title: '哥林多前书', credits: 3, area: 'bible', courseId: 'c_1cor', focus: '福音进入真实教会的圣洁、合一与秩序。' },
  { seq: 9, title: '以弗所书', credits: 2, area: 'bible', courseId: 'c_ephesians', focus: '在基督里的教会身份、合一与生活。' },
  { seq: 10, title: '希伯来书', credits: 3, area: 'bible', courseId: 'c_hebrews', focus: '基督、圣约、祭司、献祭与救赎成全。' },
  { seq: 11, title: '雅各书', credits: 2, area: 'bible', courseId: 'c_dr_james', focus: '信心与行为、智慧、公义与群体生活。' },
  { seq: 12, title: '帖撒罗尼迦前后书', credits: 2, area: 'bible', courseId: 'c_thess', focus: '主再来、复活、盼望、警醒与忍耐。' },

  // ---------- 信仰基础与生命 7 门 16 学分 ----------
  { seq: 13, title: '新信徒教材', credits: 2, area: 'foundation', courseId: 'c_newbeliever_material', focus: '初信者的基础真理、信仰生活与教会归属。' },
  { seq: 14, title: '新信徒事工', credits: 2, area: 'foundation', courseId: 'c_newbeliever', focus: '初信陪伴、牧养关怀、门训与安全边界。' },
  { seq: 15, title: '确信生活', credits: 2, area: 'foundation', courseId: 'c_assurance', focus: '救恩确据、身份与稳定的信仰生活。' },
  { seq: 16, title: '门徒生活', credits: 2, area: 'foundation', courseId: 'c_disciple', focus: '跟随基督、品格、顺服与日常见证。' },
  { seq: 17, title: '祷告与灵修生活', credits: 3, area: 'foundation', courseId: 'c_prayer', focus: '以经文、祷告和规律灵修建立与神同行。' },
  { seq: 18, title: '神话语的内在医治', credits: 3, area: 'foundation', courseId: 'c_healing_inner', focus: '经文、祷告、身份、关系修复与生命更新。' },
  { seq: 19, title: '礼拜学', credits: 2, area: 'foundation', courseId: 'c_worship_order', focus: '礼拜的圣经基础、秩序、参与与敬拜生活。' },

  // ---------- 事奉与使命 4 门 10 学分 ----------
  { seq: 20, title: '传道法', credits: 3, area: 'ministry', courseId: 'c_evangelism', focus: '清楚传讲福音、聆听对象与实际见证。' },
  { seq: 21, title: '讲道学', credits: 3, area: 'ministry', courseId: 'c_homiletics', focus: '从经文到信息、表达与讲道实践。' },
  { seq: 22, title: '异象与使命', credits: 2, area: 'ministry', courseId: 'c_vision_mission', focus: '教会使命、属灵异象与事奉方向。' },
  { seq: 23, title: '人工智能与教牧实践', credits: 2, area: 'ministry', courseId: 'c_ai_ministry', focus: '合宜使用 AI、资料核验、隐私与牧养责任。' },

  // ---------- 历史、文化与传统 4 门 10 学分 ----------
  { seq: 24, title: '世界教会史', credits: 3, area: 'heritage', courseId: 'c_world_church_history', focus: '教会在全球历史中的发展、复兴、分歧与见证。' },
  { seq: 25, title: '中国教会史与信仰根基', credits: 3, area: 'heritage', courseId: 'c_china_church_history', focus: '中国教会历史、信仰传承与处境中的持守。' },
  { seq: 26, title: '以色列文化', credits: 2, area: 'heritage', courseId: 'c_israel_culture', focus: '圣经背景、犹太文化与理解经文的处境。' },
  { seq: 27, title: '基督教宗派与神学思想', credits: 2, area: 'heritage', courseId: 'c_denominations', focus: '主要传统、共同根基、重要分歧与合一。' },

  // ---------- 实践训练 5 项 7 学分（不是课程，不进 OFFICIAL_CATALOG）----------
  { seq: 28, title: '读经训练', credits: 1, area: 'practicum', focus: '每日一章，建立持续读经与整本圣经意识。' },
  { seq: 29, title: '灵修训练', credits: 1, area: 'practicum', focus: '平日灵修，建立安静、默想与顺服的节奏。' },
  { seq: 30, title: '祷告训练', credits: 2, area: 'practicum', focus: '每次 5–10 分钟，建立稳定、以经文为中心的祷告。' },
  { seq: 31, title: '传道训练', credits: 2, area: 'practicum', focus: '在真实关系与处境中操练见证与福音分享。' },
  { seq: 32, title: '奉献训练', credits: 1, area: 'practicum', focus: '学习管家责任、感恩与自愿奉献；不按实际金额评分。' },
];

export const BTH_COURSES = BTH_REQUIREMENTS.filter(r => r.area !== 'practicum');
export const BTH_PRACTICUMS = BTH_REQUIREMENTS.filter(r => r.area === 'practicum');

const sum = (rows: BthRequirement[]) => rows.reduce((a, r) => a + r.credits, 0);

/** 课程 27 门 70 学分。 */
export const BTH_COURSE_CREDITS = sum(BTH_COURSES);
/** 实践训练 5 项 7 学分 —— V1.0 起计入毕业学分（此前的 11 项训练制度不计学分）。 */
export const BTH_PRACTICUM_CREDITS = sum(BTH_PRACTICUMS);
/** 完整培养要求 77 学分。B.Th 毕业总学分以此为准。 */
export const BTH_TOTAL_CREDITS = BTH_COURSE_CREDITS + BTH_PRACTICUM_CREDITS;

export const bthCreditsByArea = (): Record<BthAreaKey, number> => {
  const out = {} as Record<BthAreaKey, number>;
  for (const a of BTH_AREAS) out[a.key] = sum(BTH_REQUIREMENTS.filter(r => r.area === a.key));
  return out;
};

export const bthRequirementsOf = (area: BthAreaKey) => BTH_REQUIREMENTS.filter(r => r.area === area);

/**
 * 方案里引用的课程，必须在课程目录里存在、挂着学士层、且学分与本表一致。
 * 供测试与开发期自检使用 —— 返回空数组表示两份数据对得上。
 */
export const bthCatalogMismatches = (): string[] => {
  const out: string[] = [];
  for (const r of BTH_COURSES) {
    const c = r.courseId ? catalogById(r.courseId) : undefined;
    if (!c) { out.push(`${r.title}：课程目录里找不到 ${r.courseId}`); continue; }
    if (c.title !== r.title) out.push(`${r.title}：目录里叫「${c.title}」`);
    if (c.level !== AcademicLevel.BTH) out.push(`${r.title}：目录里的层级是 ${c.level ?? '无'}，不是 B.Th`);
    if (c.credits !== r.credits) out.push(`${r.title}：目录学分 ${c.credits ?? '无'} ≠ 方案学分 ${r.credits}`);
  }
  const bthInCatalog = OFFICIAL_CATALOG.filter(c => c.level === AcademicLevel.BTH);
  if (bthInCatalog.length !== BTH_COURSES.length) {
    out.push(`目录里挂 B.Th 的有 ${bthInCatalog.length} 门，方案是 ${BTH_COURSES.length} 门`);
  }
  return out;
};
