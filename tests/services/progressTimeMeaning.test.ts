import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import { mergeProgress } from '../../services/courseProgressStore';

/**
 * 服务端那个进度时间到底是什么意思 —— 以及客户端能不能分辨。
 *
 * ## 它在界面上**没有被显示**
 *
 * 全仓没有任何一处把进度的 `updatedAt` 渲染成日期（grep `updatedAt` 只命中
 * CoursesView 里挑课那段与注释）。「我的学习进度」那张卡上写的是课名、讲师、
 * 进度条、「X% 完成」，没有时间。所以**不存在把补报时间显示成「学习于 X」
 * 这种文案**。
 *
 * ## 但排序本身是一句断言
 *
 * 那张卡说的是「继续上次学习」。它按 `updatedAt` 挑最近的一门 ——
 * 于是「谁更晚」这件事就成了用户看得见的结论。
 *
 * ## 客户端分辨不了的两条经过（下面第一条用例把它钉死）
 *
 * ```
 * 经过 R（补报）      9-13 在本机学了 A → 9-14 在本机学了 B
 *                     A 那次上报失败，9-15 重试成功 → 服务端 A.updated_at = 9-15
 * 经过 D（另一台设备） 9-13 在本机学了 A → 9-14 在本机学了 B
 *                     9-15 在另一台设备上把 A 的同一节又标了一次（进度没涨）
 *                     → 服务端 A.updated_at = 9-15
 * ```
 *
 * 两条给到 `mergeProgress` 的输入**一模一样**：本机 {A:9-13, B:9-14}、
 * 服务端 {A: 同样的进度, 9-15}。可事实不同 —— 经过 R 里学员最后学的是 B。
 *
 * 根因：`app_course_progress.updated_at` 是**服务端记下这次进度写入的时刻**
 * （backend/src/staging/courseStore.ts 的 putProgress，默认 Date.now()），
 * 没有任何字段记「学习发生在什么时候」。要分辨就得由客户端在上报时带上
 * 学习时刻、服务端存下来 —— 那是**加列 + 契约变更**，属产品决定，
 * 已登记（status-app.json 的 known_limits / open_questions）。
 *
 * 所以这一组用例不主张某种「正确顺序」，只把**现状与不可分辨性**钉住，
 * 免得以后有人把这个时间当成「学习发生时间」去写文案或做判断。
 */

const SEP13 = '2026-09-13T00:00:00.000Z';
const SEP14 = '2026-09-14T00:00:00.000Z';
const SEP15 = '2026-09-15T00:00:00.000Z';

beforeEach(() => { localStorage.clear(); setScopedIdentity('userA'); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); });

describe('进度时间的含义：客户端能拿到什么、不能断言什么', () => {
  it('☐ 补报 与 另一台设备重标：到合并层的输入完全一样（分辨不了）', () => {
    const local = {
      A: { progress: 50, completedLessons: 5, updatedAt: SEP13 },
      B: { progress: 30, completedLessons: 3, updatedAt: SEP14 },
    };
    /* 经过 R：本机 9-13 学的 A，上报失败，9-15 才补报成功 —— 进度没变。 */
    const serverRetry = { A: { progress: 50, completedLessons: 5, updatedAt: SEP15 } };
    /* 经过 D：另一台设备 9-15 把 A 的同一节又标了一次 —— 进度同样没变。 */
    const serverOtherDevice = { A: { progress: 50, completedLessons: 5, updatedAt: SEP15 } };

    expect(serverRetry, '两条经过给到客户端的东西本来就一样').toEqual(serverOtherDevice);
    expect(mergeProgress(local, serverRetry))
      .toEqual(mergeProgress(local, serverOtherDevice));
  });

  it('☐ 现状：进度没涨但服务端时间更晚时，那一门会被算成「最近的」', () => {
    const merged = mergeProgress(
      {
        A: { progress: 50, completedLessons: 5, updatedAt: SEP13 },
        B: { progress: 30, completedLessons: 3, updatedAt: SEP14 },
      },
      { A: { progress: 50, completedLessons: 5, updatedAt: SEP15 } },
    );
    /* 这是**现状记录**，不是在主张它一定对：经过 D 下对，经过 R 下就指错了课。
       要分对错需要「学习发生时刻」这个字段 —— 产品决定，已登记。 */
    expect(merged.A.updatedAt).toBe(SEP15);
    expect(merged.B.updatedAt).toBe(SEP14);
    expect(merged.A.progress, '进度不该被时间影响').toBe(50);
  });

  it('☐ 服务端不带时间时不许凭空补一个（老服务端 / 没写过那一列）', () => {
    const merged = mergeProgress(
      { A: { progress: 50, completedLessons: 5, updatedAt: SEP13 } },
      { A: { progress: 80, completedLessons: 8 } },
    );
    expect(merged.A.progress).toBe(80);
    expect(merged.A.updatedAt, '编了一个时间出来').toBe(SEP13);
  });
});
