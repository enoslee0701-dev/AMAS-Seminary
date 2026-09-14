import type { FailureReason } from './apiResult';

/**
 * 现在屏幕上这份课程目录，到底是**学院的**，还是 App 内置的示例。
 *
 * ## 为什么需要它
 *
 * 拿不到目录时课程列表并不空着 —— `initialCoursesFromCache` 会回落到内置的
 * `MOCK_COURSES`，界面照样是一屏课，一个字都不说。图书馆那边早就修过同一件事
 * （拿不到真书目就明说「以下是示例条目，不是学院书目」），课程这边没有。
 *
 * ## 光看「有没有缓存」判断不出来
 *
 * `amas_courses` 那个缓存是**屏幕上有什么就写什么**（App 里那个 `[allCourses]`
 * 的 effect）。第一次离线打开时，屏幕上是内置示例课 —— 于是示例课被原样写进缓存，
 * 下次开机再读出来，和「上次在线存下的学院目录」长得一模一样。
 *
 * 所以单独记一笔来源：**只有服务端目录真的到手时**才写
 * `amas_courses_fetched_at`。有这一笔，缓存里那份才敢说是学院目录（可能过期）；
 * 没有，就只能说是内置示例。
 *
 * 这一笔是设备级的公共信息（课名、讲师、课时数），不带账号 —— 与那份缓存同级。
 */

export const CATALOG_FETCHED_KEY = 'amas_courses_fetched_at';

export type CourseCatalogState =
  /** 还没问过（首屏）。什么都不说。 */
  | { source: 'loading' }
  /** 这一份就是学院服务器刚给的。什么都不说。 */
  | { source: 'server' }
  /** 没拿到，但这台设备上次在线时存下过学院目录 —— 说清它可能过期。 */
  | { source: 'cache'; reason: FailureReason; fetchedAt: string | null }
  /** 没拿到，而且从来没拿到过 —— 现在看的是 App 内置的示例课。 */
  | { source: 'fallback'; reason: FailureReason };

/** 服务端目录到手了才记这一笔。 */
export function markCatalogFromServer(at: Date = new Date()): void {
  try { localStorage.setItem(CATALOG_FETCHED_KEY, at.toISOString()); } catch { /* 存不下就当没拿到过 */ }
}

/** 上一次真的从学院服务器拿到目录是什么时候。没拿到过就是 null。 */
export function catalogFetchedAt(): string | null {
  try { return localStorage.getItem(CATALOG_FETCHED_KEY); } catch { return null; }
}

/**
 * 这一次没拿到目录，那现在屏幕上这份算什么。
 * 拿到过 → 缓存里那份（学院的，可能过期）；从没拿到过 → 内置示例。
 */
export function catalogAfterFailure(reason: FailureReason): CourseCatalogState {
  const fetchedAt = catalogFetchedAt();
  return fetchedAt ? { source: 'cache', reason, fetchedAt } : { source: 'fallback', reason };
}

/** 测试用：把「拿到过」这一笔清掉。 */
export function __clearCatalogSourceForTests(): void {
  try { localStorage.removeItem(CATALOG_FETCHED_KEY); } catch { /* ignore */ }
}
