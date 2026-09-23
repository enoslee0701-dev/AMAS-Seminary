// AMAS 官方课程目录 —— 全 App 课程的唯一来源。
// 2026-08-27 用户确认；2026-09-23 按《AMAS 课程总表 V1.0》调整学士部分。
//
// 7 大类 · 68 门：新约书卷 27 / 旧约书卷 2 / 圣经基础与研经 3 / 神学与思想 12 /
// 实践神学与牧养 18 / 历史与文化 3 / 语言与工具 3。
// 后端课程库、App 离线目录（MOCK_COURSES）、课程页分类、首页统计与网站数字都由此推导。
// `files` = 迁移时从旧合并课程转挂的讲义文件名；没有 files 且 totalLessons=0 的为“讲义筹备中”。
//
// ---- 2026-09-23《课程总表 V1.0》带来的改动（只动学士，硕士与博士条目原样保留）----
// 施工图与逐条对照见 docs/csc/bth-v1-sync-plan-2026-09-23.md。
//   · 合并 3 处：帖前+帖后 → 帖撒罗尼迦前后书；神的话语医治+内在医治 → 神话语的内在医治；
//     中国教会史+中国教会的神学根基 → 中国教会史与信仰根基。合并时保留被推荐系统引用的那个 id，
//     另一个进 RETIRED_COURSE_IDS，讲义（files）并到存活的那条上。
//   · 改名 3 处：认识圣经（圣经综合概观）→ 圣经综合概观；礼拜学（礼拜顺序）→ 礼拜学；门徒训练 → 门徒生活。
//   · 新增 4 门：旧约救赎预表神学、四福音概论、异象与使命、基督教宗派与神学思想。
//   · level=BTH 的集合重新定义为「学士培养方案 27 门」（见 services/bthProgram.ts）。
//     原先挂 BTH 但不在 V1.0 里的平信徒系统神学、小组运营、属灵争战改为无层级 —— 课与讲义都不动。

import { TheologyCategory, AcademicLevel } from '../types';

/**
 * 课程身份与内容可用性是两件事，必须分开表达：
 *  - officialCatalog / approvalStatus 说明「这门课属不属于学院」
 *  - availability 说明「现在有没有可学的内容」
 * 68 门全部是 confirmed_existing 的正式课程；其中 23 门内容尚在筹备，
 * 状态为 in_development —— 它们仍计入 68 门，不是新增课程。
 */
export type ApprovalStatus = 'confirmed_existing' | 'user_approved' | 'proposed' | 'legacy';
export type AvailabilityStatus = 'available' | 'in_development';

export interface CatalogEntry {
  id: string;
  title: string;
  category: TheologyCategory;
  level?: AcademicLevel;
  instructor?: string;
  totalLessons?: number;
  /**
   * 逐课学分。只有学士培养方案的 27 门有值 ——《课程总表 V1.0》是该方案已批准的正式学分表。
   * 其余课程的逐课学分至今未经总校批准，一律保持 undefined：不推算、不编造，
   * 页面上按「不显示学分信息」处理（学分边界见 amas-web 的 docs/handbook）。
   */
  credits?: number;
  /** 课程身份：68 门全部为 confirmed_existing（默认值，无需逐条标注） */
  approvalStatus?: ApprovalStatus;
  /** 内容可用性：默认由 totalLessons 推导，无课时即 in_development */
  availability?: AvailabilityStatus;
  /** 讲义文件名（迁移脚本据此从旧的合并课程转挂） */
  files?: string[];
}

const NT = TheologyCategory.NT, OT = TheologyCategory.OT, BB = TheologyCategory.BIBLE_BASICS,
  TH = TheologyCategory.THEOLOGY, PR = TheologyCategory.PRACTICAL, HI = TheologyCategory.HISTORY, LA = TheologyCategory.LANGUAGE;
const { BTH, MDIV, DMIN } = AcademicLevel;

export const OFFICIAL_CATALOG: CatalogEntry[] = [
  // ---------- 新约书卷 27 ----------
  { id: 'c_gospels_intro', title: '四福音概论', category: NT, level: BTH, credits: 4 },
  { id: 'c_matthew', title: '马太福音', category: NT, level: BTH, credits: 3, instructor: 'Dr. Kim Joy', totalLessons: 26 },
  { id: 'c_dr_mark', title: '马可福音', category: NT, level: DMIN, totalLessons: 2 },
  { id: 'c_dr_luke', title: '路加福音', category: NT, level: DMIN, totalLessons: 3 },
  { id: 'c_john', title: '约翰福音', category: NT, level: MDIV, instructor: 'Dr. Kim Joy', totalLessons: 24 },
  { id: 'c_acts', title: '使徒行传', category: NT, level: BTH, credits: 3, instructor: 'Dr. Kim Joy', totalLessons: 29 },
  { id: 'c_romans', title: '罗马书', category: NT, level: BTH, credits: 3, totalLessons: 1 },
  { id: 'c_1cor', title: '哥林多前书', category: NT, level: BTH, credits: 3, instructor: 'Enos', totalLessons: 10 },
  { id: 'c_2cor', title: '哥林多后书', category: NT, level: MDIV, totalLessons: 1 },
  { id: 'c_dr_galatians', title: '加拉太书', category: NT, level: DMIN, totalLessons: 1 },
  { id: 'c_ephesians', title: '以弗所书', category: NT, level: BTH, credits: 2, instructor: 'Dr. Kim Joy', totalLessons: 7 },
  { id: 'c_dr_philippians', title: '腓立比书', category: NT, level: DMIN, totalLessons: 2 },
  { id: 'c_dr_colossians', title: '歌罗西书', category: NT, level: DMIN, totalLessons: 1 },
  /* V1.0 把帖前、帖后合成一门；两个旧 id 在 App 代码里零引用，已退役。 */
  { id: 'c_thess', title: '帖撒罗尼迦前后书', category: NT, level: BTH, credits: 2 },
  { id: 'c_1tim', title: '提摩太前书', category: NT, level: DMIN, totalLessons: 2, files: ['提摩太前书.pdf', '提摩太前书（整理）.pdf'] },
  { id: 'c_2tim', title: '提摩太后书', category: NT, level: DMIN, totalLessons: 1, files: ['提摩太后书.pdf'] },
  { id: 'c_titus', title: '提多书', category: NT, level: DMIN, totalLessons: 1, files: ['提多书.pdf'] },
  { id: 'c_dr_philemon', title: '腓利门书', category: NT, level: DMIN, totalLessons: 1 },
  { id: 'c_hebrews', title: '希伯来书', category: NT, level: BTH, credits: 3, instructor: 'Dr. Kim Joy', totalLessons: 15 },
  { id: 'c_dr_james', title: '雅各书', category: NT, level: BTH, credits: 2, totalLessons: 1 },
  { id: 'c_1pet', title: '彼得前书', category: NT, level: DMIN, totalLessons: 1, files: ['彼得前书.pdf'] },
  { id: 'c_2pet', title: '彼得后书', category: NT, level: DMIN, totalLessons: 1, files: ['彼得后书.pdf'] },
  { id: 'c_1john', title: '约翰一书', category: NT, level: DMIN, totalLessons: 1, files: ['约翰一书.pdf'] },
  { id: 'c_2john', title: '约翰二书', category: NT, level: DMIN, totalLessons: 1, files: ['约翰二书.pdf'] },
  { id: 'c_3john', title: '约翰三书', category: NT, level: DMIN, totalLessons: 2, files: ['约翰三书.pdf', '约翰三书（二）.pdf'] },
  { id: 'c_dr_jude', title: '犹大书', category: NT, level: DMIN, totalLessons: 2 },
  { id: 'c_revelation', title: '启示录', category: NT, level: DMIN, instructor: 'Dr. Kim Joy', totalLessons: 23 },
  // ---------- 旧约书卷 2 ----------
  { id: 'c_dr_genesis', title: '创世记', category: OT, level: BTH, credits: 3, totalLessons: 1 },
  { id: 'c_judges', title: '士师记', category: OT },
  // ---------- 圣经基础与研经 3 ----------
  { id: 'c_bible_intro', title: '圣经综合概观', category: BB, level: BTH, credits: 3, instructor: '王恩光教授', totalLessons: 12 },
  { id: 'c_bible_geography', title: '圣经地理', category: BB },
  { id: 'c_dr_marking', title: '研经标记法', category: BB, level: DMIN, totalLessons: 1 },
  // ---------- 神学与思想 12 ----------
  { id: 'c_ot_typology', title: '旧约救赎预表神学', category: TH, level: BTH, credits: 3 },
  { id: 'c_denominations', title: '基督教宗派与神学思想', category: TH, level: BTH, credits: 2 },
  /* V1.0 之前挂 BTH，但不在学士 27 门里 —— 只去层级，课与讲义不动。 */
  { id: 'c_lay_systematic', title: '平信徒系统神学', category: TH, totalLessons: 1 },
  { id: 'c_evangelical_core', title: '福音派神学核心要义', category: TH },
  { id: 'c_contextual', title: '处境化神学', category: TH, level: MDIV, totalLessons: 1 },
  { id: 'c_christian_education', title: '基督教教育', category: TH },
  { id: 'c_dr_reformed', title: '改革宗（加尔文主义）与福音派神学', category: TH, level: DMIN, totalLessons: 1 },
  /* 中国教会的神学根基已并入历史与文化的「中国教会史与信仰根基」，此处退役。 */
  { id: 'c_ethics', title: '基督教伦理', category: TH },
  { id: 'c_worldview', title: '世界观', category: TH },
  { id: 'c_comparative_religion', title: '宗教比较', category: TH },
  { id: 'c_islam', title: '伊斯兰教理解', category: TH },
  { id: 'c_china_cults', title: '中国异端', category: TH },
  // ---------- 实践神学与牧养 18 ----------
  { id: 'c_newbeliever', title: '新信徒事工', category: PR, level: BTH, credits: 2, totalLessons: 1, files: ['新信徒事工.pdf'] },
  { id: 'c_newbeliever_material', title: '新信徒教材', category: PR, level: BTH, credits: 2, totalLessons: 1, files: ['新信徒教材.pdf'] },
  { id: 'c_basics', title: '基督徒生活基础', category: PR, instructor: '李恩慈牧师', totalLessons: 8 },
  { id: 'c_assurance', title: '确信生活', category: PR, level: BTH, credits: 2, totalLessons: 1 },
  { id: 'c_disciple', title: '门徒生活', category: PR, level: BTH, credits: 2, instructor: '陈恩典牧师', totalLessons: 10 },
  { id: 'c_prayer', title: '祷告与灵修生活', category: PR, level: BTH, credits: 3, instructor: '林恩光师母', totalLessons: 6 },
  { id: 'c_worship_order', title: '礼拜学', category: PR, level: BTH, credits: 2, totalLessons: 1 },
  { id: 'c_evangelism', title: '传道法', category: PR, level: BTH, credits: 3, totalLessons: 1 },
  { id: 'c_vision_mission', title: '异象与使命', category: PR, level: BTH, credits: 2 },
  /* V1.0 前挂 BTH，但不在学士 27 门里 —— 只去层级，课与讲义不动。 */
  { id: 'c_smallgroup', title: '小组运营', category: PR, totalLessons: 1 },
  { id: 'c_warfare', title: '属灵争战', category: PR, totalLessons: 1 },
  /* 神的话语医治 + 内在医治 合成一门；保留 c_healing_inner（被推荐系统引用），讲义两边并过来。 */
  {
    id: 'c_healing_inner', title: '神话语的内在医治', category: PR, level: BTH, credits: 3, totalLessons: 5,
    files: ['一日内在医治.pdf', '内在医治.pdf', '医治疾病.pdf', '宣告神话语的医治.pdf', '通过宣告神的话语医治疾病.pdf'],
  },
  { id: 'c_homiletics', title: '讲道学', category: PR, level: BTH, credits: 3 },
  { id: 'c_preaching_practicum', title: '讲道实习', category: PR },
  { id: 'c_worship_studies', title: '敬拜学', category: PR },
  { id: 'c_counseling', title: '协谈学（牧会相谈）', category: PR, level: MDIV, totalLessons: 1 },
  { id: 'c_church_ops', title: '教会运营', category: PR, level: MDIV, totalLessons: 1 },
  { id: 'c_sunday_school', title: '主日学教育', category: PR },
  // ---------- 历史与文化 3 ----------
  { id: 'c_israel_culture', title: '以色列文化', category: HI, level: BTH, credits: 2 },
  { id: 'c_world_church_history', title: '世界教会史', category: HI, level: BTH, credits: 3 },
  /* 中国教会史 + 中国教会的神学根基 合成一门，留在历史与文化。 */
  { id: 'c_china_church_history', title: '中国教会史与信仰根基', category: HI, level: BTH, credits: 3 },
  // ---------- 语言与工具 3 ----------
  { id: 'c_greek', title: '希腊语', category: LA, level: MDIV, totalLessons: 9 },
  { id: 'c_hebrew', title: '希伯来语', category: LA },
  { id: 'c_ai_ministry', title: '人工智能与教牧实践', category: LA, level: BTH, credits: 2 },
];

/**
 * 退役课程 id：迁移后必须从课程库删除，且代码里零引用。
 * 前 4 个是旧的合并课程（已按书卷/主题拆分）；
 * 后 4 个是 2026-09-23《课程总表 V1.0》三处合并里被并掉的那一侧。
 */
// 注意：必须写成一行 —— tests/services/courseReferenceIntegrity.test.ts 是按「含 RETIRED_COURSE_IDS 的行」
// 豁免退役登记的，拆成多行会让登记本身被当成 active 引用。
export const RETIRED_COURSE_IDS = ['c_dr_pastoral', 'c_dr_peter', 'c_dr_johannine', 'c_healing', 'c_1thess', 'c_2thess', 'c_healing_word', 'c_china_theology'];

export const CATEGORY_ORDER: TheologyCategory[] = [NT, OT, BB, TH, PR, HI, LA];

// ---- 身份与可用性的兼容默认值 ----
// 说明：这些是**只读派生函数**，本轮不接入任何 UI。现有课程展示行为完全不变
// （课程页仍按 totalLessons 显示「讲义筹备中」）。接线时机见 Phase 1。

/** 课程身份：68 门全部是学院已确认拥有的正式课程。 */
export const approvalStatusOf = (c: CatalogEntry): ApprovalStatus => c.approvalStatus ?? 'confirmed_existing';

/** 内容可用性：显式声明优先，否则由课时数推导；无课时 = 内容筹备中。 */
export const availabilityOf = (c: CatalogEntry): AvailabilityStatus =>
  c.availability ?? ((c.totalLessons ?? 0) > 0 ? 'available' : 'in_development');

/** 是否可作为「现在开始」的入口。in_development 只能出现在「稍后探索」。 */
export const canStartNow = (c: CatalogEntry): boolean =>
  approvalStatusOf(c) === 'confirmed_existing' && availabilityOf(c) === 'available';

/** 内容筹备中的课程仍属于 68 门正式课程，只是暂无可学内容。 */
export const IN_DEVELOPMENT_LABEL = '课程内容筹备中';

export const catalogCounts = () => ({
  total: OFFICIAL_CATALOG.length,                                             // 恒为 68
  available: OFFICIAL_CATALOG.filter(c => availabilityOf(c) === 'available').length,
  inDevelopment: OFFICIAL_CATALOG.filter(c => availabilityOf(c) === 'in_development').length,
});

export const catalogById = (id: string) => OFFICIAL_CATALOG.find(c => c.id === id);
export const catalogCountByCategory = (): Record<TheologyCategory, number> => {
  const out = {} as Record<TheologyCategory, number>;
  for (const c of CATEGORY_ORDER) out[c] = OFFICIAL_CATALOG.filter(e => e.category === c).length;
  return out;
};
export const CATALOG_TOTAL = OFFICIAL_CATALOG.length; // 68
