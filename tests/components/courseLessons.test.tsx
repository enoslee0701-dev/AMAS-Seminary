import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 课程详情与上课。
 *
 * 修前：68 门课里 61 门没有自己的内容，详情页拿《哥林多前书》的简介和目录顶上
 * （打开「四福音概论」看到的是哥林多教会的纷争）；新用户一进来就「已学完 1 节」。
 */

vi.mock('../../services/coursesService', () => ({
  listCourseFiles: async () => ({ ok: true, data: [] }),
  uploadCourseFile: async () => ({ ok: false, reason: 'not-configured' }),
  downloadCourseFile: async () => ({ ok: false, reason: 'not-configured' }),
  fetchCourseFileBytes: async () => ({ ok: false, reason: 'not-configured' }),
  isBackendConfigured: () => false,
}));
vi.mock('../../services/supabaseAuth', () => ({ fetchRoles: async () => [] }));

const demo = vi.hoisted(() => `简介：示范简介
适用人群：所有人
目标：
- 会用

# 甲课
甲课的正文。

## 测验
? 选哪个
- 错的
+ 对的
= 因为它对

# 乙课
乙课的正文。

# 丙课
`);
vi.mock('../../services/courseContent', async importOriginal => {
  const real = await importOriginal<typeof import('../../services/courseContent')>();
  const { parseCourseContent } = await import('../../services/courseContent/parse');
  return { ...real, loadCourseContent: async (id: string) => (id === 'c_demo' ? parseCourseContent(demo).content : real.loadCourseContent(id)) };
});

import CourseDetailView from '../../components/CourseDetailView';
import { OFFICIAL_CATALOG } from '../../services/catalog';
import { coursesWithContent } from '../../services/courseContent';
import { setScopedIdentity } from '../../services/scopedLocalStore';

let host: HTMLDivElement; let root: Root;
const text = () => document.body.textContent ?? '';
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const button = (re: RegExp) => [...document.querySelectorAll('button')].find(b => re.test((b.textContent || '').trim())) as HTMLButtonElement | undefined;
const click = async (el?: Element | null) => { if (!el) throw new Error('找不到要点的东西'); await act(async () => { (el as HTMLElement).click(); }); await settle(); };
const progress = vi.fn();
const mount = async (id: string, extra: object = {}) => {
  const course = { id, title: `课-${id}`, instructor: '某老师', category: '圣经研究', progress: 0, totalLessons: 0, completedLessons: 0, thumbnail: '', ...extra } as any;
  await act(async () => { root.render(<CourseDetailView key={id} course={course} onUpdateCourse={() => {}} onBack={() => {}} onProgressChange={progress} />); });
  await settle();
};

beforeEach(() => {
  localStorage.clear(); setScopedIdentity('u1'); progress.mockClear(); window.scrollTo = () => {};
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); setScopedIdentity(null); localStorage.clear(); });

describe('每门课只显示自己的内容', () => {
  it('★ 没有内容文件的课不再显示《哥林多前书》', async () => {
    const without = OFFICIAL_CATALOG.filter(c => !coursesWithContent().includes(c.id));
    expect(without.length).toBe(61);
    for (const c of without.slice(0, 12)) {
      await mount(c.id);
      expect(text(), c.title).not.toContain('哥林多');
      expect(text(), c.title).toContain('简介还在准备中');
    }
  });

  it('★ 新用户打开课程，进度是 0', async () => {
    await mount('c_1cor');
    /* 课程内容是按需加载的：机器忙的时候要多等几拍。 */
    for (let i = 0; i < 200 && !text().includes('0/10 课时'); i += 1) {
      await act(async () => { await new Promise(r => setTimeout(r, 10)); });
    }
    expect(text()).toContain('0/10 课时');
    expect(text()).toContain('哥林多教会');
  });
});

describe('上课', () => {
  it('★ 开始学习 → 测验 → 下一节，进度随之上报', async () => {
    await mount('c_demo');
    await click(button(/^开始学习$/));
    expect(text()).toContain('甲课的正文');

    expect(button(/学完了/)!.disabled, '有测验的课要先做完').toBe(true);
    await click(document.querySelectorAll('input[type=radio]')[1]);
    await click(button(/提交答案/));
    expect(text()).toContain('答对 1 / 1 题');
    expect(text()).toContain('因为它对');

    await click(button(/学完了，进入下一节/));
    expect(progress).toHaveBeenLastCalledWith('c_demo', 33, 1);
    expect(text()).toContain('乙课的正文');
    await click(button(/^学完了$/));                         // 丙课还没内容，回到课程页
    expect(progress).toHaveBeenLastCalledWith('c_demo', 67, 2);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(text(), '测验成绩留在课节列表里').toContain('测验答对 1/1');
  });

  it('★ 中途离开，下次从上次那一节接着学', async () => {
    await mount('c_demo', { completedLessons: 1 });
    await click(button(/^继续学习$/));
    expect(text()).toContain('乙课的正文');
    await click(document.querySelector('[aria-label="返回课程"]'));
    await mount('c_other'); await mount('c_demo', { completedLessons: 1 });
    expect(text()).toContain('第 2 节 · 乙课');
  });

  it('没有正文的课节标「筹备中」，打不开', async () => {
    await mount('c_demo', { completedLessons: 2 });
    const row = [...document.querySelectorAll('h3')].find(h => h.textContent?.includes('丙课'))!;
    await click(row);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(text()).toContain('这一节还在筹备中');
  });
});
