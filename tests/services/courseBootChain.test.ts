import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import {
  saveCourseProgress, readCourseProgress, mergeProgress,
  initialCoursesFromCache, progressFromCourses, resolveBootProgress,
} from '../../services/courseProgressStore';

/**
 * 学习进度的**启动链路**，用隔离夹具逐条走一遍。
 *
 * 之前只验到「存了能读回来」。真正决定学员看不看得到进度的是启动那一串：
 *
 * ```
 * 目录缓存不存在 / 坏了 / 读的时候直接抛   ← App 这三条都 return MOCK_COURSES，
 *                                          绕开了当前账号的进度
 * 离线重启                                 拿不到目录、也拿不到服务端进度
 * 远端回得慢                               回来时不能把这期间学的进度顶回去
 * 换账号                                   上一个人的进度不能留在界面上
 * ```
 *
 * 这里不挂 App：把那段初始化收成纯函数，用假的读取器直接喂各种坏情况。
 * 不连后端、不碰真实数据。
 */

const BASE = [
  { id: 'c1', title: '哥林多前书', instructor: '某老师', progress: 0, completedLessons: 0 },
  { id: 'c2', title: '约翰福音', instructor: '另一位', progress: 0, completedLessons: 0 },
];

beforeEach(() => { localStorage.clear(); setScopedIdentity('userA'); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); });

describe('目录缓存的三种坏情况，都不能把进度丢掉', () => {
  it('★ 缓存不存在：目录用内置那份，进度仍是当前账号自己的', () => {
    saveCourseProgress('c1', 60, 3);
    const out = initialCoursesFromCache({ readRaw: () => null, base: BASE, progress: readCourseProgress() });
    expect(out.find(c => c.id === 'c1')).toMatchObject({ progress: 60, completedLessons: 3 });
    expect(out.find(c => c.id === 'c2')).toMatchObject({ progress: 0 });
  });

  it('★ 缓存是坏的 JSON：一样不丢进度，也不崩', () => {
    saveCourseProgress('c1', 60, 3);
    const out = initialCoursesFromCache({ readRaw: () => '{这不是 JSON', base: BASE, progress: readCourseProgress() });
    expect(out.find(c => c.id === 'c1')!.progress).toBe(60);
  });

  it('★ 缓存能解析但不是数组：当没有，用内置目录', () => {
    saveCourseProgress('c1', 60, 3);
    const out = initialCoursesFromCache({ readRaw: () => '"一个字符串"', base: BASE, progress: readCourseProgress() });
    expect(out).toHaveLength(2);
    expect(out.find(c => c.id === 'c1')!.progress).toBe(60);
  });

  it('★ 读取本身抛异常（隐私模式 / 存储被禁）：不崩，进度照旧', () => {
    saveCourseProgress('c1', 60, 3);
    const out = initialCoursesFromCache({
      readRaw: () => { throw new Error('SecurityError'); },
      base: BASE,
      progress: readCourseProgress(),
    });
    expect(out.find(c => c.id === 'c1')!.progress).toBe(60);
  });

  it('★ 缓存正常：目录字段用缓存那份，进度只认当前账号那份', () => {
    saveCourseProgress('c1', 60, 3);
    const cached = JSON.stringify([
      { id: 'c1', title: '哥林多前书（新封面）', instructor: '某老师', progress: 99, completedLessons: 9 },
      { id: 'cx', title: '学院新开的课', instructor: '教务处', progress: 0, completedLessons: 0 },
    ]);
    const out = initialCoursesFromCache({ readRaw: () => cached, base: BASE, progress: readCourseProgress() });
    expect(out.find(c => c.id === 'c1')).toMatchObject({ title: '哥林多前书（新封面）', progress: 60, completedLessons: 3 });
    expect(out.find(c => c.id === 'cx'), '缓存里多出来的课要留着').toBeTruthy();
    expect(out.find(c => c.id === 'cx')!.progress, '缓存里的进度一律作废').toBe(0);
  });

  it('★ 换账号：同一份缓存，乙看到 0，甲还是 60', () => {
    saveCourseProgress('c1', 60, 3);
    const cached = JSON.stringify(BASE);
    const asA = initialCoursesFromCache({ readRaw: () => cached, base: BASE, progress: readCourseProgress() });
    expect(asA.find(c => c.id === 'c1')!.progress).toBe(60);

    setScopedIdentity('userB');
    const asB = initialCoursesFromCache({ readRaw: () => cached, base: BASE, progress: readCourseProgress() });
    expect(asB.find(c => c.id === 'c1')!.progress).toBe(0);
  });
});

describe('离线重启：这台设备上学的，重开还在', () => {
  it('★ 没有目录、没有服务端，光靠本机那份也能恢复', () => {
    saveCourseProgress('c1', 40, 2);
    /* 「重开 App」：内存全丢，只剩 localStorage。 */
    const restored = initialCoursesFromCache({ readRaw: () => null, base: BASE, progress: readCourseProgress() });
    expect(restored.find(c => c.id === 'c1')).toMatchObject({ progress: 40, completedLessons: 2 });
  });
});

describe('远端回得慢：不能把这期间学的进度顶回去', () => {
  it('★ 请求在飞的时候又学了两节：合并结果不回退', () => {
    saveCourseProgress('c1', 20, 1);                       // 发请求那会儿的进度
    const serverSnapshot = { c1: { progress: 20, completedLessons: 1 } };

    /* 响应还没回来，用户又学了两节（本机已落盘 + 界面上也是这个数）。 */
    saveCourseProgress('c1', 60, 3);
    const onScreen = [{ id: 'c1', title: 'A', progress: 60, completedLessons: 3 }];

    const merged = resolveBootProgress({
      onScreen: progressFromCourses(onScreen),
      local: readCourseProgress(),
      server: serverSnapshot,
    });
    expect(merged.c1, '迟到的服务端快照不该把 60% 顶回 20%').toMatchObject({ progress: 60, completedLessons: 3 });
  });

  it('★ 本机落盘失败、只有界面上有新进度：也不能被迟到的响应顶掉', () => {
    /* 模拟本机写不进去：本机停在 20%，而这次的 60% 只活在界面上。 */
    saveCourseProgress('c1', 20, 1);
    const onScreen = [{ id: 'c1', title: 'A', progress: 60, completedLessons: 3 }];
    const merged = resolveBootProgress({
      onScreen: progressFromCourses(onScreen),
      local: readCourseProgress(),
      server: { c1: { progress: 20, completedLessons: 1 } },
    });
    expect(merged.c1.completedLessons).toBe(3);
  });

  it('★ 服务端确实更靠前（换台设备学的）：那就用服务端那份', () => {
    saveCourseProgress('c1', 20, 1);
    const merged = resolveBootProgress({
      onScreen: progressFromCourses([{ id: 'c1', title: 'A', progress: 20, completedLessons: 1 }]),
      local: readCourseProgress(),
      server: { c1: { progress: 80, completedLessons: 4 } },
    });
    expect(merged.c1.completedLessons).toBe(4);
  });

  it('★ 三方合并与两方合并同一条规则：各取进度多的', () => {
    const two = mergeProgress({ c1: { progress: 10, completedLessons: 1 } }, { c1: { progress: 30, completedLessons: 2 } });
    const three = resolveBootProgress({
      onScreen: {},
      local: { c1: { progress: 10, completedLessons: 1 } },
      server: { c1: { progress: 30, completedLessons: 2 } },
    });
    expect(three.c1).toMatchObject({ progress: two.c1.progress, completedLessons: two.c1.completedLessons });
  });
});

describe('App 侧的接线（行为已在上面逐条验过，这里只钉住调用点）', () => {
  it('★ 首屏走纯函数，启动合并带上界面当下那份', async () => {
    const fs = await import('node:fs');
    const app = fs.readFileSync('App.tsx', 'utf8');
    expect(app).toContain('initialCoursesFromCache({');
    expect(app, '不能再有绕开进度的 return MOCK_COURSES').not.toContain('if (!savedCoursesStr) return MOCK_COURSES;');
    /* 合并改在 setAllCourses 的 updater 里拿 prev（不再用 ref）——
       那条时序为什么必须这么写，见 tests/components/courseBootScheduling.test.tsx。 */
    expect(app).toMatch(/setAllCourses\(prev =>[\s\S]{0,300}progressFromCourses\(prev\)/);
  });
});
