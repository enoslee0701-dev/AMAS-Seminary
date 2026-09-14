import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 学完一节、**本机没存下**之后，还补得回来吗。
 *
 * ## 复现的缺口
 *
 * ```
 * 学完一节 → saveCourseProgress() 写本机（配额满 / 隐私模式会失败）
 *          → pushCourseProgress() 推服务端
 * ```
 *
 * 服务端那条有状态、有提示、有重试；本机这条原来什么都没有：
 *
 * ```
 * 没配后端 / 没登录    syncTracker 的 available() 为假 → 状态停在 idle
 *                      → 界面**一个字都不说**，学员以为记上了，重开回到上一次那份
 * 配了后端两边都失败    界面说了，但「重试保存进度」只重推服务端，
 *                      本机那份腾出空间也补不回来
 * ```
 *
 * 这一包补的就是这两处：本机失败要说得出口，并且**真的补得回来**。
 * 存储层用合成的失败开关（不碰真实配额），云端一律替身，不发真实请求。
 */

let cloudStatus: { state: string; reason?: string; retryable?: boolean; meta?: { courseId: string; localSaved?: boolean } } = { state: 'idle' };
const retryCloudMock = vi.fn();
vi.mock('../../services/courseProgressSync', () => ({
  getCourseProgressStatus: (id: string) => (cloudStatus.meta?.courseId === id ? cloudStatus : { state: 'idle' }),
  subscribeCourseProgress: () => () => {},
  retryCourseProgress: (...a: unknown[]) => retryCloudMock(...a),
}));

import CourseProgressNotice from '../../components/CourseProgressNotice';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import { saveCourseProgress, readCourseProgress } from '../../services/courseProgressStore';
import { recordLocalSave, __resetLocalSaveForTests } from '../../services/courseProgressLocalSave';

/** 自己实现的假 storage：happy-dom 里 spyOn(Storage.prototype) 拦不到。 */
class FakeStorage {
  private map = new Map<string, string>();
  /** true 时所有写入静默失败（配额满 / 隐私模式的合成版）。 */
  refuse = false;
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { if (this.refuse) throw new DOMException('QuotaExceededError'); this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

let fake: FakeStorage;
let realStorage: Storage;
let host: HTMLDivElement;
let root: Root;

const mount = async (courseId = 'c1') => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<CourseProgressNotice courseId={courseId} />); });
};
const text = () => host.textContent ?? '';
const btn = (re: RegExp) => [...host.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;
const click = async (el: Element | null) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};

/** 走真实路径：写本机 → 记下这一次的结果（App.tsx 里就是这两句）。 */
const learnOneLesson = (courseId: string, progress: number, lessons: number) => {
  const owner = setScopedIdentityAndGet();
  const ok = saveCourseProgress(courseId, progress, lessons, owner);
  recordLocalSave(courseId, progress, lessons, owner, ok);
  return ok;
};
let currentId: string | null = 'userA';
const setScopedIdentityAndGet = () => currentId;

/** 同上，但在 act 里跑：记下结果会**当场**派发给已挂载的界面。 */
const learn = async (courseId: string, progress: number, lessons: number) => {
  let ok = false;
  await act(async () => { ok = learnOneLesson(courseId, progress, lessons); });
  return ok;
};

/** 换账号（App 换人时走的就是 setScopedIdentity 这一步）。 */
const switchTo = async (id: string | null) => {
  currentId = id;
  await act(async () => { setScopedIdentity(id); });
};

beforeEach(() => {
  cloudStatus = { state: 'idle' };
  retryCloudMock.mockReset();
  __resetLocalSaveForTests();
  fake = new FakeStorage();
  realStorage = window.localStorage;
  Object.defineProperty(window, 'localStorage', { value: fake, configurable: true, writable: true });
  currentId = 'userA';
  setScopedIdentity('userA');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Object.defineProperty(window, 'localStorage', { value: realStorage, configurable: true, writable: true });
  setScopedIdentity(null);
});

describe('本机存不下：要说得出口（云端根本没跑的那一路）', () => {
  it('★ 没配后端 / 没登录时本机写失败：界面要说，而不是一声不吭', async () => {
    fake.refuse = true;
    expect(learnOneLesson('c1', 40, 4)).toBe(false);

    await mount('c1');

    expect(text(), '本机没存下却一个字都不说').toContain('没能记到这台设备上');
    expect(btn(/再试一次保存到这台设备/), '没有补救入口').not.toBeNull();
  });

  it('★ 点「再试一次保存到这台设备」：空间腾出来之后**真的**写进去了', async () => {
    fake.refuse = true;
    learnOneLesson('c1', 40, 4);
    await mount('c1');

    fake.refuse = false;                       // 用户清了空间
    await click(btn(/再试一次保存到这台设备/));

    expect(readCourseProgress()['c1'], '按钮点了却没写进本机').toMatchObject({ progress: 40, completedLessons: 4 });
    expect(text()).toContain('已经记在这台设备上');
    expect(btn(/再试一次保存到这台设备/), '已经存好了还留着按钮').toBeNull();
  });

  it('★ 还是写不进去：不许改口说已保存', async () => {
    fake.refuse = true;
    learnOneLesson('c1', 40, 4);
    await mount('c1');

    await click(btn(/再试一次保存到这台设备/));   // 空间还是满的

    expect(text()).toContain('没能记到这台设备上');
    expect(text(), '写失败却说已经记上了').not.toContain('已经记在这台设备上');
    expect(readCourseProgress()['c1']).toBeUndefined();
  });

  it('★ 补写之前换了人：不写进新账号的桶，也不替旧账号补写', async () => {
    fake.refuse = true;
    learnOneLesson('c1', 40, 4);               // 甲学的
    await mount('c1');

    await switchTo('userB');                    // 换成乙
    fake.refuse = false;
    const button = btn(/再试一次保存到这台设备/);
    if (button) await click(button);            // 乙点了（或界面已经不给了）

    expect(readCourseProgress()['c1'], '甲的进度补写进了乙的桶').toBeUndefined();
    await switchTo('userA');
    expect(readCourseProgress()['c1'], '也不该背着甲往他桶里写').toBeUndefined();
  });

  it('☐ 本机存下了就不显示这一条（护栏）', async () => {
    expect(learnOneLesson('c1', 40, 4)).toBe(true);
    await mount('c1');
    expect(host.querySelector('[data-testid="course-progress-notice"]')).toBeNull();
  });
});

describe('云端也失败的那一路：两条补救各走各的', () => {
  it('★ 云端失败 + 本机失败：既能重推云端，也能补写本机', async () => {
    fake.refuse = true;
    learnOneLesson('c1', 40, 4);
    cloudStatus = { state: 'failed', reason: 'network', retryable: true, meta: { courseId: 'c1', localSaved: false } };
    await mount('c1');

    expect(text()).toContain('没能记到这台设备上');
    expect(btn(/重试保存进度/), '云端那条重试不见了').not.toBeNull();
    expect(btn(/再试一次保存到这台设备/), '本机那条补救不见了').not.toBeNull();

    fake.refuse = false;
    await click(btn(/再试一次保存到这台设备/));
    expect(readCourseProgress()['c1']).toMatchObject({ progress: 40, completedLessons: 4 });
    expect(retryCloudMock, '补写本机不该顺手替服务端发请求').not.toHaveBeenCalled();
  });
});

describe('补写成功之后又学了一节：新结果要顶掉旧提示', () => {
  it('★ 同一门课再次没存下：不许拿上一次的成功盖住这一次的失败', async () => {
    fake.refuse = true;
    await learn('c1', 40, 4);
    await mount('c1');

    fake.refuse = false;
    await click(btn(/再试一次保存到这台设备/));          // 40% 补写成功
    expect(text()).toContain('已经记在这台设备上');

    fake.refuse = true;
    await learn('c1', 50, 5);                            // 又学一节，这次又没存下

    expect(text(), '上一次的成功盖住了这一次的失败').toContain('没能记到这台设备上');
    expect(text(), '这一次没存下，界面却还说已经记上了').not.toContain('已经记在这台设备上了');
    expect(btn(/再试一次保存到这台设备/), '第二次失败之后补救入口不见了').not.toBeNull();

    fake.refuse = false;
    await click(btn(/再试一次保存到这台设备/));          // 第二次补写
    expect(readCourseProgress()['c1'], '补写的不是这一次的 50%').toMatchObject({ progress: 50, completedLessons: 5 });
    expect(text()).toContain('已经记在这台设备上');
  });

  it('★ 云端也失败时补写成功：同一个框里不能一边说没存下、一边说已存下', async () => {
    fake.refuse = true;
    await learn('c1', 40, 4);
    cloudStatus = { state: 'failed', reason: 'network', retryable: true, meta: { courseId: 'c1', localSaved: false } };
    await mount('c1');

    fake.refuse = false;
    await click(btn(/再试一次保存到这台设备/));

    expect(text(), '补写成功了，上面那句还说没能记到这台设备上').not.toContain('没能记到这台设备上');
    expect(text()).toContain('已经记在这台设备上');
    expect(btn(/重试保存进度/), '云端那条重试被连累没了').not.toBeNull();

    fake.refuse = true;
    await learn('c1', 50, 5);                            // 云端这一路也一样：新失败要顶掉旧成功
    expect(text(), '第二次没存下，界面还留着上一次的成功').toContain('没能记到这台设备上');
    expect(btn(/再试一次保存到这台设备/), '第二次失败之后补救入口不见了').not.toBeNull();
  });
});

describe('同一门课换了账号、组件还挂着', () => {
  it('★ 甲的失败不许留在乙眼前', async () => {
    fake.refuse = true;
    await learn('c1', 40, 4);                            // 甲的 40% 没存下
    await mount('c1');
    expect(text()).toContain('没能记到这台设备上');

    await switchTo('userB');                             // 乙登录，这一页没卸载

    expect(host.querySelector('[data-testid="course-progress-notice"]'), '乙看见了甲的失败').toBeNull();
  });

  it('☐ 乙自己也有一条待补写：按钮补的是乙那一条，甲的桶一个字节都不动（护栏）', async () => {
    fake.refuse = true;
    await learn('c1', 40, 4);                            // 甲：40% 没存下
    await mount('c1');

    await switchTo('userB');
    await learn('c1', 10, 1);                            // 乙：自己学了一节，也没存下

    fake.refuse = false;
    await click(btn(/再试一次保存到这台设备/));

    expect(readCourseProgress()['c1'], '补进乙桶的不是乙自己那一条').toMatchObject({ progress: 10, completedLessons: 1 });
    await switchTo('userA');
    expect(readCourseProgress()['c1'], '顺手把甲的桶也写了').toBeUndefined();
  });
});
