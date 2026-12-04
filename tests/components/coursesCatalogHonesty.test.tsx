import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 课程列表：**拿不到学院目录时，它并不空着**——那就得说清现在看的是什么。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   docs/project-memory/PRODUCT_OVERVIEW.md「主要模块 · 课程（列表、详情、
 *        收藏、进度）」
 * 入口   底部导航「课程」→ CoursesView（App.tsx currentView === ViewState.COURSES）
 * ```
 *
 * ## 已有的后继修复（对照，不重跑）
 *
 * 图书馆那边早就修过同一件事：`listBooks()` 失败时组件保留六本示例书，原来一个字
 * 不说，现在明说「以下是示例条目，不是学院书目」，并按 503 / 没配 / 连不上分开讲、
 * 重试有意义才给按钮（tests/components/library/libraryUnavailable.test.tsx）。
 *
 * 课程这边没有：`listCourses()` 失败时 App 保留首屏那份 ——
 * `initialCoursesFromCache` 回落到内置的 `MOCK_COURSES` —— 于是学员看到的是
 * 一屏看起来完全正常的课程，没有任何办法知道这不是学院的课。
 *
 * ## 「有没有缓存」判断不出来源
 *
 * `amas_courses` 是**屏幕上有什么就写什么**（App 里 [allCourses] 那个 effect）。
 * 第一次离线打开时屏幕上是内置示例课，于是示例课被原样写进缓存 ——
 * 下次开机读出来和「上次在线存下的学院目录」长得一模一样。
 * 所以单独记一笔来源（services/courseCatalogSource）。
 *
 * 合成数据，不连任何服务。
 */

import CoursesView from '../../components/CoursesView';
import { TheologyCategory, AcademicLevel } from '../../types';
import type { CourseCatalogState } from '../../services/courseCatalogSource';

const COURSE = {
  id: 'c1', title: '马太福音', instructor: '李牧师',
  category: TheologyCategory.NT, level: AcademicLevel.BTH,
  thumbnail: '', progress: 0, totalLessons: 12, completedLessons: 0,
} as any;

let host: HTMLDivElement;
let root: Root;
const onReloadCatalog = vi.fn();

const mount = async (catalog?: CourseCatalogState) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <CoursesView
        courses={[COURSE]}
        onAddCourse={() => {}}
        onUpdateCourse={() => {}}
        onCourseClick={() => {}}
        onOpenPocketTheology={() => {}}
        catalog={catalog}
        onReloadCatalog={onReloadCatalog}
      />,
    );
  });
};
const banner = () => host.querySelector('[data-testid="course-catalog-status"]');
const bannerText = () => banner()?.textContent ?? '';
const retryBtn = () => [...host.querySelectorAll('button')]
  .find(b => /重试加载课程目录/.test(b.textContent || '')) || null;

beforeEach(() => { onReloadCatalog.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('拿不到学院课程目录时，界面不许装作一切正常', () => {
  it('★ 从来没拿到过（503）：明说这是 App 内置的示例课程，并说清原因', async () => {
    await mount({ source: 'fallback', reason: 'unavailable' });
    expect(banner(), '一屏示例课，界面一个字都不说').not.toBeNull();
    expect(bannerText()).toContain('随 App 附带的课程目录');
    expect(bannerText(), '原因说得不准').toContain('暂时不可用');
    expect(bannerText()).not.toContain('连不上');
  });

  it('★ 没配后端：说没配，不说成连不上', async () => {
    await mount({ source: 'fallback', reason: 'not-configured' });
    expect(bannerText()).toContain('没有配置后端地址');
    expect(retryBtn(), '没配后端重试一百次也一样，不该给重试').toBeNull();
  });

  it('★ 上次在线存下过学院目录：说这是上次那份、可能不是最新的，并带上日期', async () => {
    await mount({ source: 'cache', reason: 'network', fetchedAt: '2026-09-13T02:00:00.000Z' });
    expect(bannerText()).toContain('上次在线时存下的学院课程目录');
    expect(bannerText(), '没说可能过期').toContain('可能不是最新的');
    expect(bannerText()).toContain('2026-09-13');
    expect(bannerText(), '把上次存下的学院目录说成了附带的那份').not.toContain('随 App 附带');
  });

  it('★ 连得上就能重试：点一下真的再去取一次', async () => {
    await mount({ source: 'cache', reason: 'network', fetchedAt: '2026-09-13T02:00:00.000Z' });
    const b = retryBtn();
    expect(b, '连不上是可重试的，却没有重试入口').not.toBeNull();
    await act(async () => { b!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onReloadCatalog).toHaveBeenCalledTimes(1);
  });

  it('重试键热区 ≥ 44px（verify-touch-targets 实测原为 97×31）', async () => {
    await mount({ source: 'cache', reason: 'network', fetchedAt: '2026-09-13T02:00:00.000Z' });
    expect(retryBtn()!.style.minHeight).toBe('44px');
  });

  it('★ 服务器给的是空目录：说清这不是失败，也说清下面这些不是学院当前的课程', async () => {
    await mount({ source: 'server-empty', fetchedAt: null });
    expect(banner(), '空目录时列表没清空，却一个字都不说').not.toBeNull();
    expect(bannerText()).toContain('空的');
    expect(bannerText(), '把服务端的实情说成了加载失败').not.toContain('没有完成');
    expect(bannerText()).toContain('不是学院当前的课程目录');
    expect(bannerText()).toContain('随 App 附带的课程目录');
    expect(retryBtn(), '再取一次是有意义的').not.toBeNull();
  });

  it('★ 空目录 + 以前在线拿到过：说下面是上次存下的那份，不说成内置示例', async () => {
    await mount({ source: 'server-empty', fetchedAt: '2026-09-13T02:00:00.000Z' });
    expect(bannerText()).toContain('上次在线存下的学院目录');
    expect(bannerText()).toContain('2026-09-13');
    expect(bannerText()).not.toContain('随 App 附带的课程目录');
  });

  it('☐ 真拿到了学院目录就什么都不显示（护栏：别没事吓唬人）', async () => {
    await mount({ source: 'server' });
    expect(banner()).toBeNull();
  });

  it('☐ 还在问的时候也不先说什么（护栏）', async () => {
    await mount({ source: 'loading' });
    expect(banner()).toBeNull();
  });

  it('☐ 没传这个 prop 时不炸、也不乱说（护栏：其它调用方）', async () => {
    await mount(undefined);
    expect(banner()).toBeNull();
    expect(host.textContent || '').toContain('马太福音');
  });
});
