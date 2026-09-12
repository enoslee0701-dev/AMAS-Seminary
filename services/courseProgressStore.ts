/**
 * 学习进度的**本机留存**。
 *
 * ## 为什么要有这一层
 *
 * 在这之前，课程进度只活在 React state 里：`handleCourseProgress` 改 state、
 * 再 `pushCourseProgress` 上报，启动时从 `listMyProgress()` 重灌。也就是说
 *
 * ```
 * 没配后端 / 连不上 / 503  →  标记完成只在这次会话里有效  →  重开 App 全部归零
 * ```
 *
 * 学习进度记录是这个 App 答应学员的事，不能只在联网时才算数。
 * （实测反例见 evidence-app-round47/progress-before.cjs：全仓没有任何一处把
 * 进度写进本机存储。）
 *
 * ## 规矩
 *
 * ```
 * 按账号分桶   经 services/scopedLocalStore（键 amas_course_progress:user:<id>）
 *              没有身份既不读也不写 —— 进度是私人的，不给下一个登录的人看
 * 写完读回     那一层负责逐字节核对；写不成如实返回 false，由界面决定怎么说
 * 合并规则     跟服务端那份合并时**取进度多的那一个**（口袋神学 mergePtState
 *              用的是同一条）：本机可能比服务端新（上报失败），服务端也可能
 *              比本机新（换了设备学的），谁都不该无条件盖掉对方
 * 只存数字     每门课 { progress, completedLessons, updatedAt }，
 *              不碰课程目录本身
 * ```
 */
import { readScoped, writeScoped } from './scopedLocalStore';

export const COURSE_PROGRESS_KEY = 'amas_course_progress';

export interface StoredProgress {
  progress: number;
  completedLessons: number;
  /** 本机这份是什么时候记下的（ISO）。合并时只作参考，不作裁决依据。 */
  updatedAt?: string;
}

export type ProgressMap = Record<string, StoredProgress>;

const isEntry = (v: unknown): v is StoredProgress =>
  !!v && typeof v === 'object'
  && typeof (v as StoredProgress).progress === 'number'
  && typeof (v as StoredProgress).completedLessons === 'number';

/** 这个账号在这台设备上记下的进度。读不出来 / 形状不对就当没有。 */
export function readCourseProgress(): ProgressMap {
  try {
    const raw = readScoped(COURSE_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ProgressMap = {};
    for (const [id, v] of Object.entries(parsed)) if (isEntry(v)) out[id] = v;
    return out;
  } catch {
    return {};
  }
}

/**
 * 记下某一门课的进度。
 *
 * `owner` 给异步调用方用（发起时 `getScopedIdentity()` 记下，回调里带着它）——
 * 身份已经变了就放弃这次写入，别把甲的进度写进乙。
 * 返回是否真的落盘，**写不成不要对用户说「已经记下了」**。
 */
export function saveCourseProgress(
  courseId: string,
  progress: number,
  completedLessons: number,
  owner?: string | null,
): boolean {
  if (!courseId) return false;
  const next: ProgressMap = {
    ...readCourseProgress(),
    [courseId]: { progress, completedLessons, updatedAt: new Date().toISOString() },
  };
  try {
    return writeScoped(COURSE_PROGRESS_KEY, JSON.stringify(next), owner);
  } catch {
    return false;
  }
}

/**
 * 本机那份与服务端那份合并：**每门课各取进度多的那一个**。
 *
 * 谁都可能是新的 —— 本机可能是上报失败留下的最新一次，服务端可能是换台设备
 * 学的。取多的那一边，不会把任何一边学过的东西抹掉。
 */
export function mergeProgress(local: ProgressMap, server: ProgressMap): ProgressMap {
  const out: ProgressMap = { ...local };
  for (const [id, s] of Object.entries(server || {})) {
    if (!isEntry(s)) continue;
    const l = out[id];
    out[id] = !l || s.completedLessons > l.completedLessons || (s.completedLessons === l.completedLessons && s.progress > l.progress)
      ? { ...s }
      : l;
  }
  return out;
}

/**
 * 把一份进度贴到课程列表上。
 *
 * App 启动、以及换账号之后都走这一条：**当前账号没有的课一律归零**，
 * 免得上一个人的进度留在界面上。
 */
export function applyProgressToCourses<T extends { id: string; progress?: number; completedLessons?: number }>(
  courses: T[],
  map: ProgressMap,
): T[] {
  return courses.map(c => {
    const entry = map[c.id];
    return entry
      ? { ...c, progress: entry.progress, completedLessons: entry.completedLessons }
      : { ...c, progress: 0, completedLessons: 0 };
  });
}

/**
 * 整份写回（启动合并之后用）。
 *
 * 合并的结果里可能有**服务端更靠前**的那几门课 —— 不写回本机的话，下次离线打开
 * 又回到旧的那份。写不成只记日志：这种情况下服务端仍有那份，没有东西会丢。
 */
export function writeCourseProgressMap(map: ProgressMap, owner?: string | null): boolean {
  try {
    return writeScoped(COURSE_PROGRESS_KEY, JSON.stringify(map), owner);
  } catch {
    return false;
  }
}

/**
 * 目录缓存里**不放个人进度**。
 *
 * `amas_courses` 是一份不带账号的目录缓存（课名、讲师、封面、课时数…），
 * 可写进去的是整个课程对象 —— 里面带着 `progress` / `completedLessons`。
 * 于是甲学到 60% 之后，乙在同一台设备登录，**首屏**拿到的初始值就是甲的 60%
 * （按身份重算要等挂载后的 effect 才跑）。
 *
 * 目录本身是公共的，缓存它没问题；个人进度归 `amas_course_progress:user:<id>`。
 * 所以写缓存之前把这两个字段清成 0。
 */
export function stripProgressForCache<T extends { progress?: number; completedLessons?: number }>(
  courses: T[],
): T[] {
  return courses.map(c => ({ ...c, progress: 0, completedLessons: 0 }));
}
