// 每个人的课节学习记录：上次学到第几节、音视频听到哪里、测验得分。
// 只存本机（按身份分开）；「学完几节」另走 courseProgressSync 同步到账号。

import { readScoped, writeScoped } from './scopedLocalStore';

const KEY = 'amas_lesson_record';

export interface CourseRecord {
  lastLesson?: number;
  /** 课节号 → 播放到的秒数。 */
  position?: Record<number, number>;
  /** 课节号 → 最近一次测验答对的题数与总题数。 */
  quiz?: Record<number, { right: number; total: number }>;
}

const readAll = (): Record<string, CourseRecord> => {
  try { return JSON.parse(readScoped(KEY) || '{}') as Record<string, CourseRecord>; } catch { return {}; }
};

export const getCourseRecord = (courseId: string): CourseRecord => readAll()[courseId] ?? {};

export function updateCourseRecord(courseId: string, change: (r: CourseRecord) => CourseRecord): void {
  const all = readAll();
  writeScoped(KEY, JSON.stringify({ ...all, [courseId]: change(all[courseId] ?? {}) }));
}
