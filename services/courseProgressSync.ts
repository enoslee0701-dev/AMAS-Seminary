import { getAccessToken, getCurrentUser } from './authService';
import { setCourseProgress } from './coursesService';
import { failed } from './apiResult';
import { createSyncTracker, type SyncStatus } from './syncTracker';

/**
 * 课程学习进度的后台同步状态。
 *
 * ## 这里和成长档案不一样的地方
 *
 * 进度**没有本机持久化** —— 只在 React state 里，启动时从
 * `listMyProgress()` 重灌。所以同步失败之后重开 App 进度就没了。
 * 措辞必须照这个事实写，不能说「这台设备上的记录还在」。
 *
 * 版本与归属两条边界走 `services/syncTracker.ts`（成长档案那边踩过的坑，
 * 收在一处，不再各写一份）。
 */

export interface CourseProgressMeta {
  courseId: string;
  progress: number;
  completedLessons: number;
}

interface Payload extends CourseProgressMeta {}

const tracker = createSyncTracker<Payload, CourseProgressMeta>({
  available: () => Boolean(getAccessToken()),
  currentOwner: () => getCurrentUser()?.id ?? null,
  async push(p) {
    const r = await setCourseProgress(p.courseId, p.progress, p.completedLessons);
    return failed(r) ? r.reason : null;
  },
});

export type CourseProgressStatus = SyncStatus<CourseProgressMeta>;

export const getCourseProgressStatus = (): CourseProgressStatus => tracker.getStatus();
export const subscribeCourseProgress = (fn: (s: CourseProgressStatus) => void): (() => void) =>
  tracker.subscribe(fn);

/** 记一次进度。`owner` 由调用方在发起时取，便于测试与归属绑定。 */
export function pushCourseProgress(
  courseId: string,
  progress: number,
  completedLessons: number,
  owner: string | null = getCurrentUser()?.id ?? null,
): Promise<void> {
  const meta = { courseId, progress, completedLessons };
  return tracker.run(meta, owner, meta);
}

/** 把上一次没同步上去的那一条原样再推一次。换人之后是空操作。 */
export const retryCourseProgress = (): Promise<void> => tracker.retry();
