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

/**
 * 一个桶里**最近一次**本机写入的结果。
 *
 * `seq` 是这条结果的版本号（全局单调递增，0 表示还没有任何结果）。
 * 界面拿它认「我说的那句话说的是哪一次」—— 上一版只用一个 boolean
 * `localJustSaved`，只在 courseId 变了才清：
 *
 * ```
 * 40% 没存下 → 点补写、成功 → 界面说「已经记在这台设备上了」
 *            → 又学一节到 50%、又没存下
 *            → 订阅只更新了状态，那句成功还挂在上面，补写按钮也跟着不见了
 * ```
 *
 * （监督在 4b90de5 上给的反例。）带上版本号之后，新结果一落地，
 * 旧的那句话自然就不再属于「这一次」。
 */
export interface LocalSaveRecord {
  state: LocalSaveState;
  seq: number;
  /** 这一次写的是哪一份进度。没有结果时是 null。 */
  progress: number | null;
  completedLessons: number | null;
  /** 这一次结果属于谁。桶键已经带了身份，这里留一份好让界面在渲染那一刻自查。 */
  owner: string | null;
}

/** 补写的结果：成功时带上它产生的那条记录的版本号。 */
export interface LocalRetryResult {
  ok: boolean;
  seq: number;
}

export interface PendingLocalSave {
  courseId: string;
  progress: number;
  completedLessons: number;
  owner: string | null;
}

const bucketKey = (owner: string | null, courseId: string) => `${owner ?? ''}::${courseId}`;

/** 还没有任何结果时的那一份（共享同一个对象，省得每次读都造新的）。 */
const NO_RECORD: LocalSaveRecord = {
  state: 'unknown', seq: 0, progress: null, completedLessons: null, owner: null,
};

/** 版本号全局单调 —— 跨桶也不重复，换了账号旧版本号不可能对上新记录。 */
let seqCounter = 0;

/** 每个桶最近一次本机写入的结果。 */
const records = new Map<string, LocalSaveRecord>();
/** 每个桶还等着补写的那一条（只留最新的一条：同一门课后一次覆盖前一次）。 */
const pending = new Map<string, PendingLocalSave>();
/**
 * 订阅按 **courseId** 挂，身份在派发那一刻才解析。
 * （上一版按桶键挂，于是换了账号之后同一个订阅还盯着上一个人的桶。）
 */
const listeners = new Map<string, Set<(r: LocalSaveRecord) => void>>();

function emit(courseId: string): void {
  const rec = getLocalSaveRecord(courseId);
  listeners.get(courseId)?.forEach(fn => { try { fn(rec); } catch { /* 订阅方自己的问题 */ } });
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
  records.set(key, {
    state: ok ? 'saved' : 'failed',
    seq: ++seqCounter,
    progress, completedLessons, owner,
  });
  if (ok) pending.delete(key);
  else pending.set(key, { courseId, progress, completedLessons, owner });
  emit(courseId);
}

/** 这门课在**当前身份**下，最近一次本机写入的结果。 */
export function getLocalSaveRecord(courseId: string): LocalSaveRecord {
  return records.get(bucketKey(getScopedIdentity(), courseId)) ?? NO_RECORD;
}

/** 还等着补写的那一条（当前身份）。没有就是 null。 */
export function getPendingLocalSave(courseId: string): PendingLocalSave | null {
  return pending.get(bucketKey(getScopedIdentity(), courseId)) ?? null;
}

/** 订阅这门课的结果变化。收到的永远是**当前身份**那一份。 */
export function subscribeLocalSave(courseId: string, fn: (r: LocalSaveRecord) => void): () => void {
  let set = listeners.get(courseId);
  if (!set) { set = new Set(); listeners.set(courseId, set); }
  set.add(fn);
  return () => { set!.delete(fn); };
}

/**
 * 再试一次把这一条写进这台设备。
 *
 * 返回**这一次**的真实结果：写成了才 ok，界面才可以改口；连同它产生的那条记录的
 * 版本号一起给出去，界面据此认「我那句成功说的是哪一次」。
 * 身份已经变了就一个字节都不写（`saveCourseProgress` 自己也会再核一次 owner）。
 */
export function retryLocalSave(courseId: string): LocalRetryResult {
  const now = getScopedIdentity();
  const key = bucketKey(now, courseId);
  const item = pending.get(key);
  if (!item) return { ok: false, seq: 0 };
  if (item.owner !== now) return { ok: false, seq: 0 };   // 换人了：不补写
  const ok = saveCourseProgress(item.courseId, item.progress, item.completedLessons, item.owner);
  recordLocalSave(item.courseId, item.progress, item.completedLessons, item.owner, ok);
  return { ok, seq: records.get(key)?.seq ?? 0 };
}

/**
 * 这台设备上**现在**留着的那一份（用来照实说「设备上还是上一次那份」）。
 * 读的是当前身份自己的桶。
 */
export function keptOnDevice(courseId: string): { progress: number; completedLessons: number } | null {
  const entry = readCourseProgress()[courseId];
  return entry ? { progress: entry.progress, completedLessons: entry.completedLessons } : null;
}

/** 测试用：清掉所有桶。版本号故意不回零 —— 复用的号码会让旧断言蒙混过关。 */
export function __resetLocalSaveForTests(): void {
  records.clear(); pending.clear(); listeners.clear();
}
