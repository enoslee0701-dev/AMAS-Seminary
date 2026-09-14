import { saveCourseProgress, readCourseProgress } from './courseProgressStore';
import { getScopedIdentity } from './scopedLocalStore';

/**
 * 「这一节的进度**没能记到这台设备上**」—— 记着它，并且给一条补救的路。
 *
 * ## 原来的缺口（监督本轮点名，App.tsx 启动合并那段注释里也承认过）
 *
 * ```
 * 学完一节 → saveCourseProgress() 写本机（配额满 / 隐私模式会失败）
 *          → pushCourseProgress() 推服务端
 * ```
 *
 * 服务端那条有状态、有提示、有重试（services/courseProgressSync）。
 * 本机这条**一个都没有**：
 *
 * ```
 * 没配后端 / 没登录   syncTracker 的 available() 为假 → run 直接返回、状态停在 idle
 *                     → 界面一个字都不说。学员以为记上了，重开 App 回到上一次那份
 * 配了后端但两边都失败  界面说了，可「重试保存进度」只重推**服务端**，
 *                     本机那份永远补不回来（腾出空间之后也没有入口）
 * 启动合并            写回的 base 只含「本机 + 服务端」，屏幕上那份更新却没落盘时
 *                     不会被补写 —— 它只活在这次会话里
 * ```
 *
 * 这一层就补这三处：**记下这一次的失败（连同发起时的身份）**，给出状态与
 * 一个显式的「再试一次保存到这台设备」。重试成功才改口说已保存。
 *
 * ## 身份
 *
 * 桶键是 `owner::courseId`，跟 `courseProgressSync` 同一套。
 * 重试时若身份已经变了，**什么都不写**（也不写回原来那个人的桶：
 * 他已经离开这台设备的这个会话；补救是当事人自己的动作）。
 */

export type LocalSaveState = 'unknown' | 'saved' | 'failed';

export interface PendingLocalSave {
  courseId: string;
  progress: number;
  completedLessons: number;
  owner: string | null;
}

const bucketKey = (owner: string | null, courseId: string) => `${owner ?? ''}::${courseId}`;

/** 每个桶最近一次本机写入的结果。 */
const states = new Map<string, LocalSaveState>();
/** 每个桶还等着补写的那一条（只留最新的一条：同一门课后一次覆盖前一次）。 */
const pending = new Map<string, PendingLocalSave>();
const listeners = new Map<string, Set<(s: LocalSaveState) => void>>();

function emit(key: string): void {
  const s = states.get(key) ?? 'unknown';
  listeners.get(key)?.forEach(fn => { try { fn(s); } catch { /* 订阅方自己的问题 */ } });
}

/**
 * 记一次本机写入的结果。`ok === false` 时把这一条留着，等人来补写。
 *
 * `owner` 由调用方在**发起那一刻**取，不在这里问「现在是谁」——
 * 写盘是同步的，但调用方那一侧可能已经隔了几个 await。
 */
export function recordLocalSave(
  courseId: string,
  progress: number,
  completedLessons: number,
  owner: string | null,
  ok: boolean,
): void {
  if (!courseId) return;
  const key = bucketKey(owner, courseId);
  states.set(key, ok ? 'saved' : 'failed');
  if (ok) pending.delete(key);
  else pending.set(key, { courseId, progress, completedLessons, owner });
  emit(key);
}

/** 这门课在**当前身份**下，最近一次本机写入的结果。 */
export function getLocalSaveState(courseId: string): LocalSaveState {
  return states.get(bucketKey(getScopedIdentity(), courseId)) ?? 'unknown';
}

/** 还等着补写的那一条（当前身份）。没有就是 null。 */
export function getPendingLocalSave(courseId: string): PendingLocalSave | null {
  return pending.get(bucketKey(getScopedIdentity(), courseId)) ?? null;
}

export function subscribeLocalSave(courseId: string, fn: (s: LocalSaveState) => void): () => void {
  const key = bucketKey(getScopedIdentity(), courseId);
  let set = listeners.get(key);
  if (!set) { set = new Set(); listeners.set(key, set); }
  set.add(fn);
  return () => { set!.delete(fn); };
}

/**
 * 再试一次把这一条写进这台设备。
 *
 * 返回**这一次**的真实结果：写成了才 true，界面才可以改口。
 * 身份已经变了就一个字节都不写（`saveCourseProgress` 自己也会再核一次 owner）。
 */
export function retryLocalSave(courseId: string): boolean {
  const now = getScopedIdentity();
  const item = pending.get(bucketKey(now, courseId));
  if (!item) return false;
  if (item.owner !== now) return false;              // 换人了：不补写
  const ok = saveCourseProgress(item.courseId, item.progress, item.completedLessons, item.owner);
  recordLocalSave(item.courseId, item.progress, item.completedLessons, item.owner, ok);
  return ok;
}

/**
 * 这台设备上**现在**留着的那一份（用来照实说「设备上还是上一次那份」）。
 * 读的是当前身份自己的桶。
 */
export function keptOnDevice(courseId: string): { progress: number; completedLessons: number } | null {
  const entry = readCourseProgress()[courseId];
  return entry ? { progress: entry.progress, completedLessons: entry.completedLessons } : null;
}

/** 测试用：清掉所有桶。 */
export function __resetLocalSaveForTests(): void {
  states.clear(); pending.clear(); listeners.clear();
}
