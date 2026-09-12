import { getAccessToken, getCurrentUser } from './authService';
import { setCourseProgress } from './coursesService';
import { failed } from './apiResult';
import { createSyncTracker, type SyncStatus, type SyncTracker } from './syncTracker';

/**
 * 课程学习进度的后台同步状态 —— **每门课各记各的**。
 *
 * ## 和成长档案的两处不同
 *
 * ```
 * 没有本机持久化   进度只在 React state 里，启动时从 listMyProgress() 重灌。
 *                  失败之后重开 App 就回到上次保存的位置 ——
 *                  措辞不能照搬那句「这台设备上的记录还在」。
 * 不是一份而是多条 成长档案是一份，课程进度是每门课一条。
 *                  上一版用一个全局 tracker，于是 A 课失败之后 B 课成功
 *                  会把 A 的失败与重试候选一起抹掉，用户再也补不回 A；
 *                  A、B 并发时先发的那门还会被当成过期结果丢掉。
 *                  （监督在 b4d749a 上指出，两门课同 owner 复现过。）
 * ```
 *
 * 所以按 **owner + courseId** 分桶：一门课的结果只影响它自己。
 * 「版本 + 归属」两条边界仍由 `services/syncTracker.ts` 统一提供，
 * 每个桶各有一份自己的序号，互不干扰。
 */

export interface CourseProgressMeta {
  courseId: string;
  progress: number;
  completedLessons: number;
  /**
   * **这一次**的进度有没有落到本机（services/courseProgressStore 的返回值）。
   *
   * 界面据此说话。只看「本机有没有这门课的记录」是不够的：旧的 20% 早就落盘、
   * 这次的 40% 写失败时，记录还在、可它不是这一次的 —— 那时说「这次已经记下了」
   * 就是假的（监督在 5cf84d9 上指出的反例）。`undefined` 表示调用方没给，
   * 界面按「不确定」处理。
   */
  localSaved?: boolean;
}

type Payload = CourseProgressMeta;
export type CourseProgressStatus = SyncStatus<CourseProgressMeta>;

const IDLE: CourseProgressStatus = { state: 'idle' };

const currentOwner = (): string | null => getCurrentUser()?.id ?? null;
const available = (): boolean => Boolean(getAccessToken());

/** 一门课 + 一个身份 = 一个桶。换人之后自然看不到、也补不了上一个人的失败。 */
const bucketKey = (owner: string | null, courseId: string): string => `${owner ?? ''}::${courseId}`;

const trackers = new Map<string, SyncTracker<Payload, CourseProgressMeta>>();

function trackerFor(owner: string | null, courseId: string): SyncTracker<Payload, CourseProgressMeta> {
  const key = bucketKey(owner, courseId);
  let t = trackers.get(key);
  if (!t) {
    t = createSyncTracker<Payload, CourseProgressMeta>({
      available,
      currentOwner,
      async push(p) {
        const r = await setCourseProgress(p.courseId, p.progress, p.completedLessons);
        return failed(r) ? r.reason : null;
      },
    });
    trackers.set(key, t);
  }
  return t;
}

/** 这门课在**当前身份**下的同步状态。没有记录就是 idle。 */
export function getCourseProgressStatus(courseId: string): CourseProgressStatus {
  return trackers.get(bucketKey(currentOwner(), courseId))?.getStatus() ?? IDLE;
}

/** 订阅这门课的状态变化。换人之后订阅的是新身份那个桶。 */
export function subscribeCourseProgress(
  courseId: string,
  fn: (s: CourseProgressStatus) => void,
): () => void {
  return trackerFor(currentOwner(), courseId).subscribe(fn);
}

/** 记一次进度。`owner` 由调用方在发起时取，便于测试与归属绑定。 */
export function pushCourseProgress(
  courseId: string,
  progress: number,
  completedLessons: number,
  owner: string | null = currentOwner(),
  localSaved?: boolean,
): Promise<void> {
  const meta: CourseProgressMeta = { courseId, progress, completedLessons, localSaved };
  return trackerFor(owner, courseId).run(meta, owner, meta);
}

/** 把这门课上一次没同步上去的那条原样再推一次。换人之后是空操作。 */
export function retryCourseProgress(courseId: string): Promise<void> {
  const t = trackers.get(bucketKey(currentOwner(), courseId));
  return t ? t.retry() : Promise.resolve();
}
