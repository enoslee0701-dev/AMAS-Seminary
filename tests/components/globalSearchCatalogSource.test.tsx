import { describe, it, expect, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';
import GlobalSearch from '../../components/GlobalSearch';
import type { CourseCatalogState } from '../../services/courseCatalogSource';
import { TheologyCategory, AcademicLevel } from '../../types';

/**
 * 全局搜索里的**课程**来源 —— 和公告那条同一个道理，而且更要紧。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「其它：GlobalSearch」；同一面板里公告已经有来源标注
 *        （第六包 globalSearchNewsSource）
 * 入口   首页右上角搜索 → 输入关键词
 * ```
 *
 * ## 缺口：读不到 ≠ 没有
 *
 * 搜索读的 `courses` 就是 App 的 `allCourses` —— 拿不到学院目录时那是
 * **App 内置的示例课程**（或上次存下的那份，第七十八 / 七十九包已经让课程页
 * 如实说明了来源）。可这一屏：
 *
 * ```
 * 列出课程   一个字不提这些是从哪来的（公告那一组却有）
 * 一条没搜到 「没有找到与「x」相关的内容」—— 把「我们没问到学院目录」
 *            说成了「学院没有这门课」
 * ```
 *
 * 纯组件测试，不连任何服务。
 */

const COURSES = [
  { id: 'c1', title: '马太福音', instructor: '李牧师', category: TheologyCategory.NT, level: AcademicLevel.BTH, thumbnail: '', progress: 0, totalLessons: 12, completedLessons: 0 },
] as any[];

let host: HTMLDivElement;
let root: Root;

const mount = async (catalog?: CourseCatalogState) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <GlobalSearch
        courses={COURSES}
        newsItems={[]}
        catalog={catalog}
        onClose={() => {}}
        onCourseClick={() => {}}
        onViewChange={() => {}}
        onOpenCollegeItem={() => {}}
      />,
    );
  });
  await act(async () => { await Promise.resolve(); });
};
const text = () => document.body.textContent ?? '';
const note = () => document.querySelector('[data-testid="search-catalog-source"]');
const type = async (v: string) => {
  const input = document.querySelector('input') as HTMLInputElement | null;
  if (!input) throw new Error('找不到搜索框');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { await Promise.resolve(); });
};

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('全局搜索 · 课程来源', () => {
  it('★ 搜到的是内置示例课时，必须当场说明不是学院课程目录', async () => {
    await mount({ source: 'fallback', reason: 'unavailable' });
    await type('马太');

    expect(text(), '搜到了课程却没列出来').toContain('马太福音');
    expect(note(), '一个字不提这些课是从哪来的').not.toBeNull();
    expect(note()!.textContent).toContain('随 App 附带的课程目录');
  });

  it('★ 一条都没搜到时：不许把「没问到目录」说成「没有这门课」', async () => {
    await mount({ source: 'fallback', reason: 'network' });
    await type('系统神学导论');

    expect(text()).toContain('没有找到');
    expect(note(), '「没有找到」旁边没有任何交代').not.toBeNull();
    expect(note()!.textContent).toContain('随 App 附带的课程目录');
    expect(note()!.textContent, '要说清搜不到可能与此有关').toContain('搜不到课程可能与此有关');
  });

  it('★ 上次在线存下的那份：说清是哪天的、可能不是最新的', async () => {
    await mount({ source: 'cache', reason: 'network', fetchedAt: '2026-09-13T02:00:00.000Z' });
    await type('马太');

    expect(note()!.textContent).toContain('上次在线时存下的学院课程目录');
    expect(note()!.textContent).toContain('2026-09-13');
    expect(note()!.textContent).not.toContain('随 App 附带的课程目录');
  });

  it('☐ 真拿到了学院目录：什么都不说（护栏）', async () => {
    await mount({ source: 'server' });
    await type('马太');

    expect(text()).toContain('马太福音');
    expect(note(), '真目录还挂一条来源说明，没事吓唬人').toBeNull();
  });

  it('☐ 老调用方不传这个 prop：不炸也不乱说（护栏）', async () => {
    await mount(undefined);
    await type('马太');

    expect(text()).toContain('马太福音');
    expect(note()).toBeNull();
  });
});
