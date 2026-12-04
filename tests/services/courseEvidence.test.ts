import { describe, it, expect } from 'vitest';
import { courseEvidence } from '../../services/christianProfile/courseEvidence';
import { buildSourceRows, computeConfidence } from '../../services/christianProfile/evidence';

const progress = {
  c_prayer: { progress: 100, completedLessons: 8 },     // 代祷者的装备课
  c_homiletics: { progress: 60, completedLessons: 3 },  // 没学完
  c_greek: { progress: 100, completedLessons: 5 },
  c_unknown: { progress: 100, completedLessons: 1 },    // 跟任何倾向都没有关系
};

describe('学完的课进入画像依据', () => {
  it('只有学完的、跟某项倾向有关的课才算，并写得出课名', () => {
    const list = courseEvidence(progress);
    expect(list.map(e => e.sourceId)).toEqual(['c_prayer', 'c_greek']);
    expect(list[0].targetOrientations).toEqual(['intercessor']);
    const row = buildSourceRows({ assessmentTags: [], scenarioPicked: 0, scenarioOffered: 0, externalEvidence: [list[0]] })
      .find(r => r.type === 'course_completion')!;
    expect(row.status).toBe('neutral');
    expect(row.detail).toMatch(/^《.+》：已学完$/);
  });

  it('不改变可信度：学完课不等于适合这项服事', () => {
    const base = { itemsAnswered: 4, scenarioOffered: 2, qualityFlagCount: 0 };
    expect(computeConfidence({ ...base, externalEvidence: courseEvidence(progress) }))
      .toEqual(computeConfidence({ ...base, externalEvidence: [] }));
  });
});
