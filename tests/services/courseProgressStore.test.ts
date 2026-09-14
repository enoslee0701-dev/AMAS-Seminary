import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import {
  readCourseProgress, saveCourseProgress, mergeProgress, COURSE_PROGRESS_KEY,
  applyProgressToCourses, writeCourseProgressMap, stripProgressForCache,
} from '../../services/courseProgressStore';

/**
 * 学习进度的本机留存。
 *
 * 在这之前进度只在 React state + 服务端：没配后端 / 连不上时，标记完成只在
 * 这次会话里有效，重开 App 全部归零（反例
 * evidence-app-round47/progress-before.cjs：全仓没有任何一处把进度写进本机）。
 *
 * 这一层按账号分桶存，并给出与服务端那份的合并规则。
 * 本机 fixture：只用 localStorage 与那一层，不连后端。
 */

beforeEach(() => { localStorage.clear(); setScopedIdentity(null); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); });

describe('记在这台设备上', () => {
  it('★ 存了就读得回来（重开 App 不再归零）', () => {
    setScopedIdentity('userA');
    expect(saveCourseProgress('c1', 40, 2)).toBe(true);
    expect(readCourseProgress().c1).toMatchObject({ progress: 40, completedLessons: 2 });
  });

  it('★ 按账号分开：换个人看不到上一个人的进度', () => {
    setScopedIdentity('userA');
    saveCourseProgress('c1', 40, 2);
    setScopedIdentity('userB');
    expect(readCourseProgress()).toEqual({});
    saveCourseProgress('c1', 10, 1);
    setScopedIdentity('userA');
    expect(readCourseProgress().c1.completedLessons, '甲那份不该被乙覆盖').toBe(2);
  });

  it('★ 没有身份就不写', () => {
    setScopedIdentity(null);
    expect(saveCourseProgress('c1', 40, 2)).toBe(false);
    expect(localStorage.getItem(COURSE_PROGRESS_KEY)).toBeNull();
  });

  it('★ 异步回调带着发起时的身份：换人了就放弃这次写入', () => {
    setScopedIdentity('userA');
    const owner = 'userA';
    setScopedIdentity('userB');          // 等待期间换了人
    expect(saveCourseProgress('c1', 90, 9, owner)).toBe(false);
    expect(readCourseProgress()).toEqual({});
  });

  it('★ 存坏了当没有，不崩', () => {
    setScopedIdentity('userA');
    saveCourseProgress('c1', 40, 2);
    localStorage.setItem(`${COURSE_PROGRESS_KEY}:user:userA`, '{不是 JSON');
    expect(readCourseProgress()).toEqual({});
  });
});

describe('和服务端那份合并：各取进度多的那一个', () => {
  it('★ 服务端更靠前就用服务端的（换台设备学过）', () => {
    const out = mergeProgress({ c1: { progress: 20, completedLessons: 1 } }, { c1: { progress: 60, completedLessons: 3 } });
    expect(out.c1.completedLessons).toBe(3);
  });

  it('★ 本机更靠前就留本机的（上报失败那次）', () => {
    const out = mergeProgress({ c1: { progress: 80, completedLessons: 4 } }, { c1: { progress: 20, completedLessons: 1 } });
    expect(out.c1.completedLessons).toBe(4);
  });

  it('★ 两边各有各的课，一门都不丢', () => {
    const out = mergeProgress({ a: { progress: 10, completedLessons: 1 } }, { b: { progress: 20, completedLessons: 2 } });
    expect(Object.keys(out).sort()).toEqual(['a', 'b']);
  });

  it('★ 服务端给了坏数据就忽略它，不抹掉本机', () => {
    const out = mergeProgress({ c1: { progress: 50, completedLessons: 5 } }, { c1: { bad: true } as never });
    expect(out.c1.completedLessons).toBe(5);
  });
});

describe('贴回课程列表 / 写回本机：走真实行为，不只看接线', () => {
  const courses = [
    { id: 'c1', title: 'A', progress: 0, completedLessons: 0 },
    { id: 'c2', title: 'B', progress: 0, completedLessons: 0 },
  ];

  it('★ 离线启动真的恢复：存过 → 重新读 → 贴回列表就是那份', () => {
    setScopedIdentity('userA');
    saveCourseProgress('c1', 60, 3);

    /* 模拟「重开 App」：内存全丢，只剩 localStorage —— 重新读一遍再贴。 */
    const restored = applyProgressToCourses(courses, readCourseProgress());
    expect(restored.find(c => c.id === 'c1')).toMatchObject({ progress: 60, completedLessons: 3 });
    expect(restored.find(c => c.id === 'c2'), '没学过的课就是 0').toMatchObject({ progress: 0, completedLessons: 0 });
  });

  it('★ 换账号贴回的是新账号那份，上一个人的不留在界面上', () => {
    setScopedIdentity('userA');
    saveCourseProgress('c1', 60, 3);
    const asA = applyProgressToCourses(courses, readCourseProgress());
    expect(asA[0].progress).toBe(60);

    setScopedIdentity('userB');
    const asB = applyProgressToCourses(asA, readCourseProgress());
    expect(asB[0], '甲的 60% 不能留在乙的界面上').toMatchObject({ progress: 0, completedLessons: 0 });
  });

  it('★ 在线合并出来的较新进度会写回本机（否则下次离线又回到旧的）', () => {
    setScopedIdentity('userA');
    saveCourseProgress('c1', 20, 1);                       // 本机旧的
    const server = { c1: { progress: 80, completedLessons: 4 } };  // 换台设备学过

    const merged = mergeProgress(readCourseProgress(), server);
    expect(writeCourseProgressMap(merged)).toBe(true);

    /* 再「重开」一次：离线读到的应当是 80，而不是 20。 */
    const restored = applyProgressToCourses(courses, readCourseProgress());
    expect(restored[0]).toMatchObject({ progress: 80, completedLessons: 4 });
  });

  it('★ 写回也受身份约束：换人了就写不进去', () => {
    setScopedIdentity('userA');
    expect(writeCourseProgressMap({ c1: { progress: 10, completedLessons: 1 } }, 'userB')).toBe(false);
    expect(readCourseProgress()).toEqual({});
  });
});

describe('接线：App 真的用上了这一层', () => {
  it('★ 落盘结果带进同步层，合并结果写回本机，启动/换账号都贴一次', async () => {
    const fs = await import('node:fs');
    const app = fs.readFileSync('App.tsx', 'utf8');
    /* 写本机也要带上**发起那一刻**的身份：这一句原来没有 owner，
       是 4b90de5 补上的（那一层换了人会自己拒写）。 */
    expect(app, '落盘结果要带给提示层').toContain('const localSaved = saveCourseProgress(courseId, progress, completedLessons, owner)');
    expect(app).toContain('pushCourseProgress(courseId, progress, completedLessons, undefined, localSaved)');
    /* 本机这一条自己也要有状态与补救（services/courseProgressLocalSave）：
       没配后端 / 没登录时云端那条根本不跑，写失败原来一个字都不说。 */
    expect(app, '本机这次的结果要记下来，界面才说得准、也才补得回来')
      .toContain('recordLocalSave(courseId, progress, completedLessons, owner, localSaved)');
    /* 写回要带上发起时的身份（换人了那一层自己会拒）——
       行为见 tests/components/appCourseBootIdentity.test.tsx。 */
    expect(app, '合并结果要写回本机，且带发起时的身份').toContain('writeCourseProgressMap(base, owner)');
    expect(app, '启动与换账号都要贴一次').toContain('applyProgressToCourses(prev, readCourseProgress())');
  });
});

describe('目录缓存里不许带个人进度', () => {
  /**
   * `amas_courses` 是一份**不带账号**的目录缓存，可写进去的是整个课程对象 ——
   * 里面带着 progress / completedLessons。甲学到 60% 之后，乙在同一台设备登录，
   * 首屏拿到的初始值就是甲的 60%（按身份重算要等挂载后的 effect 才跑）。
   * 反例见 evidence-app-round51/catalog-cache-before.cjs。
   */
  it('★ 写缓存前清掉进度，目录字段一个不动', () => {
    const cached = stripProgressForCache([
      { id: 'c1', title: '哥林多前书', instructor: '某老师', progress: 60, completedLessons: 3 },
    ]);
    expect(cached[0]).toMatchObject({ id: 'c1', title: '哥林多前书', instructor: '某老师' });
    expect(cached[0].progress).toBe(0);
    expect(cached[0].completedLessons).toBe(0);
  });

  it('★ 重演换账号首屏：缓存 + 当前账号那份 = 乙看到 0，不是甲的 60', () => {
    setScopedIdentity('userA');
    saveCourseProgress('c1', 60, 3);
    const catalogCache = stripProgressForCache(
      applyProgressToCourses([{ id: 'c1', title: 'A', progress: 0, completedLessons: 0 }], readCourseProgress()),
    );
    expect(catalogCache[0].progress, '缓存里不能留下 60').toBe(0);

    setScopedIdentity('userB');
    const firstPaintForB = applyProgressToCourses(catalogCache, readCourseProgress());
    expect(firstPaintForB[0]).toMatchObject({ progress: 0, completedLessons: 0 });

    setScopedIdentity('userA');
    const firstPaintForA = applyProgressToCourses(catalogCache, readCourseProgress());
    expect(firstPaintForA[0], '甲自己的那份还在').toMatchObject({ progress: 60, completedLessons: 3 });
  });

  it('★ App 写缓存前清进度；首屏那条改走 initialCoursesFromCache（行为见 courseBootChain）', async () => {
    const fs = await import('node:fs');
    const app = fs.readFileSync('App.tsx', 'utf8');
    expect(app).toContain('stripProgressForCache(allCourses)');
    expect(app).toContain('initialCoursesFromCache({');
  });
});
