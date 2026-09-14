import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import {
  mergeProgress, writeCourseProgressMap, readCourseProgress, progressFromCourses,
} from '../../services/courseProgressStore';

/**
 * 启动合并会不会把**本机那条「上次学习时间」**弄丢。
 *
 * ## 为什么问这个
 *
 * 「继续上次学习」（第八十二包）挑的是当前账号 `updatedAt` 最新的那门。
 * 而 App 启动时会做两次合并，其中**第一次的结果要写回本机**：
 *
 * ```ts
 * const base = mergeProgress(readCourseProgress(), myProgress);   // 本机 + 服务端
 * writeCourseProgressMap(base, owner);                            // ← 写盘
 * setAllCourses(prev => applyProgressToCourses(
 *   remote, mergeProgress(progressFromCourses(prev), base)));     // 只上屏，不写盘
 * ```
 *
 * 而服务端那份**不带时间戳** —— `GET /api/courses/progress` 回的是
 * `{ [courseId]: { progress, completedLessons } }`（backend/src/routes/courses.ts:121），
 * 客户端 `ProgressEntry` 也只有这两个字段。
 *
 * 所以：服务端那条更靠前时（在别的设备上学的），`mergeProgress` 整条换成服务端那份，
 * **本机记的那个时间就没了**，而且这一步会写回盘上。
 */

const ISO = '2026-09-13T02:00:00.000Z';

beforeEach(() => { localStorage.clear(); setScopedIdentity('userA'); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); });

describe('启动合并与「上次学习时间」', () => {
  it('★ 服务端那份更靠前、又不带时间戳：不许把本机记的那个时间一起丢掉', () => {
    const local = { c1: { progress: 50, completedLessons: 5, updatedAt: ISO } };
    const server = { c1: { progress: 80, completedLessons: 8 } };          // 别的设备上学的

    const base = mergeProgress(local, server);

    expect(base.c1.progress, '服务端更靠前，进度要按服务端的').toBe(80);
    expect(base.c1.updatedAt, '本机那条「上次学习时间」被一起丢了').toBe(ISO);
  });

  it('★ 写回盘上之后也还在（这一步是真的会写盘的）', () => {
    writeCourseProgressMap({ c1: { progress: 50, completedLessons: 5, updatedAt: ISO } }, 'userA');
    const base = mergeProgress(readCourseProgress(), { c1: { progress: 80, completedLessons: 8 } });
    expect(writeCourseProgressMap(base, 'userA')).toBe(true);

    expect(readCourseProgress().c1.updatedAt, '写回之后盘上那条没有时间了').toBe(ISO);
  });

  it('☐ 服务端自带时间戳时以服务端的为准（护栏）', () => {
    const newer = '2026-09-14T00:00:00.000Z';
    const base = mergeProgress(
      { c1: { progress: 50, completedLessons: 5, updatedAt: ISO } },
      { c1: { progress: 80, completedLessons: 8, updatedAt: newer } } as any,
    );
    expect(base.c1.updatedAt).toBe(newer);
  });

  it('☐ 打平时本来就保留本机那条（含时间戳）—— 写盘这一路没有这个问题（护栏）', () => {
    const base = mergeProgress(
      { c1: { progress: 50, completedLessons: 5, updatedAt: ISO } },
      { c1: { progress: 50, completedLessons: 5 } },
    );
    expect(base.c1.updatedAt, '打平时反而把本机时间吃掉了').toBe(ISO);
  });

  it('☐ 屏幕那份没有时间戳：合并之后也不该把已知的那个丢掉（这一份本来就不写盘）', () => {
    /* App 第二次合并是 mergeProgress(progressFromCourses(prev), base)：
       progressFromCourses 只产出 { progress, completedLessons }。
       **改时间取晚的那一边之前**，打平时留下的是屏幕那条（没有时间戳）；
       现在时间与进度分开判，已知的那个会留下来。
       这一份只喂给 applyProgressToCourses 上屏、不写回本机，所以两种行为
       对盘上都没有影响 —— 但「不丢已知信息」是更对的那个，断言跟着改。 */
    const onScreen = progressFromCourses([{ id: 'c1', progress: 50, completedLessons: 5 }]);
    expect(onScreen.c1.updatedAt).toBeUndefined();
    const merged = mergeProgress(onScreen, { c1: { progress: 50, completedLessons: 5, updatedAt: ISO } });
    expect(merged.c1.updatedAt, '已知的时间被合并丢掉了').toBe(ISO);
  });

  it('★ 两台设备：后学的那一次没多完成一节（进度打平），时间也要取更晚的', () => {
    /* 甲机上 9-13 学到 60%；乙机上 9-14 又看了同一节，进度没涨。
       服务端记的是乙机那一次（进度相同、时间更晚）。 */
    const later = '2026-09-14T08:00:00.000Z';
    const base = mergeProgress(
      { c1: { progress: 60, completedLessons: 6, updatedAt: ISO } },
      { c1: { progress: 60, completedLessons: 6, updatedAt: later } },
    );
    expect(base.c1.progress, '进度不该被改动').toBe(60);
    expect(base.c1.updatedAt, '进度打平就把更晚的学习时间丢了').toBe(later);
  });

  it('★ 服务端那次更晚、进度还更多：两样都按服务端的', () => {
    const later = '2026-09-14T08:00:00.000Z';
    const base = mergeProgress(
      { c1: { progress: 60, completedLessons: 6, updatedAt: ISO } },
      { c1: { progress: 80, completedLessons: 8, updatedAt: later } },
    );
    expect(base.c1).toMatchObject({ progress: 80, completedLessons: 8, updatedAt: later });
  });

  it('☐ 服务端进度更多、但那条时间反而更早：进度按服务端，时间留本机更晚那个', () => {
    const earlier = '2026-01-01T00:00:00.000Z';
    const base = mergeProgress(
      { c1: { progress: 60, completedLessons: 6, updatedAt: ISO } },
      { c1: { progress: 80, completedLessons: 8, updatedAt: earlier } },
    );
    expect(base.c1.progress).toBe(80);
    expect(base.c1.updatedAt, '把本机更晚的那个时间换成了更早的').toBe(ISO);
  });

  it('☐ 两边都没有时间：合并结果也不许凭空长出一个（不拿同步时刻充数）', () => {
    const base = mergeProgress(
      { c1: { progress: 60, completedLessons: 6 } },
      { c1: { progress: 80, completedLessons: 8 } },
    );
    expect(base.c1.updatedAt, '编了一个时间出来').toBeUndefined();
  });
});
