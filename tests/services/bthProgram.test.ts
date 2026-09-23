import { describe, it, expect } from 'vitest';
import {
  BTH_AREAS, BTH_REQUIREMENTS, BTH_COURSES, BTH_PRACTICUMS,
  BTH_COURSE_CREDITS, BTH_PRACTICUM_CREDITS, BTH_TOTAL_CREDITS,
  bthCreditsByArea, bthCatalogMismatches, type BthAreaKey,
} from '../../services/bthProgram';
import { OFFICIAL_CATALOG, RETIRED_COURSE_IDS } from '../../services/catalog';
import { AcademicLevel } from '../../types';

/**
 * 这份表是纸面文件《AMAS 课程总表 V1.0》（2026-09-23 Enos 逐项确认）的代码化。
 * 数字写死在这里是故意的：改学分、改门数必须先改纸面表，再改这里，不能反过来。
 */
describe('B.Th 培养方案 V1.0', () => {
  it('32 项 · 课程 27 门 70 学分 + 实践训练 5 项 7 学分 = 77 学分', () => {
    expect(BTH_REQUIREMENTS).toHaveLength(32);
    expect(BTH_COURSES).toHaveLength(27);
    expect(BTH_PRACTICUMS).toHaveLength(5);
    expect(BTH_COURSE_CREDITS).toBe(70);
    expect(BTH_PRACTICUM_CREDITS).toBe(7);
    expect(BTH_TOTAL_CREDITS).toBe(77);
  });

  it('五个种类的门数与学分与纸面表逐条对得上', () => {
    const expected: Record<BthAreaKey, { count: number; credits: number }> = {
      bible: { count: 12, credits: 34 },
      foundation: { count: 7, credits: 16 },
      ministry: { count: 4, credits: 10 },
      heritage: { count: 4, credits: 10 },
      practicum: { count: 5, credits: 7 },
    };
    const credits = bthCreditsByArea();
    for (const area of BTH_AREAS) {
      const rows = BTH_REQUIREMENTS.filter(r => r.area === area.key);
      expect(rows).toHaveLength(expected[area.key].count);
      expect(credits[area.key]).toBe(expected[area.key].credits);
    }
  });

  it('序号是 1–32 连续且不重复，每项都有核心点', () => {
    expect(BTH_REQUIREMENTS.map(r => r.seq)).toEqual(
      Array.from({ length: 32 }, (_, i) => i + 1),
    );
    for (const r of BTH_REQUIREMENTS) {
      expect(r.focus.length).toBeGreaterThan(0);
      expect(r.credits).toBeGreaterThan(0);
    }
  });

  it('27 门课程与课程目录完全对账（标题、层级、学分）', () => {
    expect(bthCatalogMismatches()).toEqual([]);
  });

  it('实践训练不进课程目录 —— 它们是训练要求，不是课程', () => {
    const titles = new Set(OFFICIAL_CATALOG.map(c => c.title));
    for (const p of BTH_PRACTICUMS) {
      expect(p.courseId).toBeUndefined();
      expect(titles.has(p.title)).toBe(false);
    }
  });

  it('方案不引用已退役的课程 ID', () => {
    const retired = new Set(RETIRED_COURSE_IDS);
    for (const r of BTH_COURSES) expect(retired.has(r.courseId!)).toBe(false);
  });

  it('学分只出现在学士课程上 —— 其余层级的逐课学分尚未批准', () => {
    const withCredits = OFFICIAL_CATALOG.filter(c => c.credits !== undefined);
    expect(withCredits).toHaveLength(27);
    for (const c of withCredits) expect(c.level).toBe(AcademicLevel.BTH);
  });

  it('对账函数确实会报错（反证：把学分改错必须被抓到）', () => {
    // 不改真实数据，只验证比对逻辑本身在工作。
    const row = BTH_COURSES[0];
    const course = OFFICIAL_CATALOG.find(c => c.id === row.courseId)!;
    const original = course.credits;
    course.credits = original! + 1;
    expect(bthCatalogMismatches().length).toBeGreaterThan(0);
    course.credits = original;
    expect(bthCatalogMismatches()).toEqual([]);
  });
});
