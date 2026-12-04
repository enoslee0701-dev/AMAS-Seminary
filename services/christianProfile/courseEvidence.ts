import { catalogById } from '../catalog';
import { readCourseProgress, type ProgressMap } from '../courseProgressStore';
import type { ChristianProfileEvidence } from './evidence';
import type { OrientationKey } from './items';
import { COURSES_BY_ORIENTATION } from './scoring';

/**
 * 学完的课，列进「判断依据」。
 *
 * 一律记为中性：学完一门课，说明有装备，不说明适合这项服事，
 * 所以不抬高、也不压低可信度。每次评估时从学习进度现算，不另存一份。
 */
export function courseEvidence(progress: ProgressMap = readCourseProgress()): ChristianProfileEvidence[] {
  return Object.entries(progress).flatMap(([courseId, p]) => {
    const targets = (Object.keys(COURSES_BY_ORIENTATION) as OrientationKey[])
      .filter(k => COURSES_BY_ORIENTATION[k].includes(courseId));
    if (p.progress < 100 || !targets.length) return [];
    const at = p.updatedAt ?? '';
    return [{
      id: `course_${courseId}`,
      type: 'course_completion' as const,
      targetOrientations: targets,
      polarity: 'neutral' as const,
      strength: 'weak' as const,
      summary: '已学完',
      sourceId: courseId,
      sourceLabel: `《${catalogById(courseId)?.title ?? courseId}》`,
      source: 'system' as const,
      observedAt: at,
      createdAt: at,
    }];
  });
}
