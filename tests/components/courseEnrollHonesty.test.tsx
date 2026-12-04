import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 课程卡上的「需报名 / 申请学习」→ 弹窗「申请加入课程 / 确认申请」。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「主要模块 · 课程」；硕士课程在卡片上标「需报名」
 * 入口   底部导航「课程」→ 课程卡右下角「申请学习」→ 弹窗「确认申请」
 * 真实报名路径（App 自己的客服答案里写着，services/aiSupportService）：
 *        「了解学校 → 入学和毕业 → 入学申请表」
 * ```
 *
 * ## 它现在实际做的事
 *
 * ```ts
 * const handleEnrollConfirm = () => {
 *   onUpdateCourse({ ...enrollPrompt, progress: Math.max(enrollPrompt.progress, 1) });
 * };
 * ```
 *
 * 三处对不上：
 *
 * ```
 * 没有申请   全仓没有任何「课程报名」的服务或路由，这一步不向任何人提交任何东西
 * 改的是公共目录  onUpdateCourse 走 PATCH /api/courses/:id —— 那是**管理员改目录**。
 *            进度是个人数据（amas_course_progress:user:<id>），目录是公共数据
 *            （写缓存前还专门 stripProgressForCache）。就算 PATCH 成功，
 *            也等于把我的进度写进所有人的目录
 * 失败还答非所问  这个部署里那条 PATCH 是**故意 501 停用**的，于是回滚并弹出
 *            管理员口吻的「课程目录改不了：这个部署里目录由 canonical 目录接管」
 *            —— 学员刚点的是「确认申请」
 * ```
 *
 * 合成课程数据，不连任何服务。
 */

import CoursesView from '../../components/CoursesView';
import { TheologyCategory, AcademicLevel } from '../../types';

const MASTER = {
  id: 'm1', title: '系统神学 I', instructor: '陈教授',
  category: TheologyCategory.THEOLOGY, level: AcademicLevel.MDIV,
  thumbnail: '', progress: 0, totalLessons: 16, completedLessons: 0,
} as any;

let host: HTMLDivElement;
let root: Root;
const onUpdateCourse = vi.fn();
const onCourseClick = vi.fn();
const onOpenAdmission = vi.fn();

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <CoursesView
        courses={[MASTER]}
        onAddCourse={() => {}}
        onUpdateCourse={onUpdateCourse}
        onCourseClick={onCourseClick}
        onOpenPocketTheology={() => {}}
        onOpenAdmission={onOpenAdmission}
      />,
    );
  });
};
const byText = (re: RegExp) => [...document.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;
const click = async (el: Element | null, what: string) => {
  if (!el) throw new Error(`找不到「${what}」`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  onUpdateCourse.mockReset(); onCourseClick.mockReset(); onOpenAdmission.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('「申请学习」不许假装替人报了名', () => {
  it('★ 点确认不许去改公共课程目录（进度是个人数据）', async () => {
    await mount();
    await click(byText(/申请学习/), '申请学习');

    const confirm = byText(/确认申请|去填入学申请表/);
    expect(confirm, '弹窗里没有任何可点的去处').not.toBeNull();
    await click(confirm, '弹窗里的主按钮');

    expect(onUpdateCourse, '把个人进度写进了公共课程目录').not.toHaveBeenCalled();
  });

  it('★ 弹窗要说清这里报不了名，并指向 App 里真正的入学申请表', async () => {
    await mount();
    await click(byText(/申请学习/), '申请学习');

    expect(text(), '没说清这里提交不了报名').toMatch(/不能|无法|这里报不了|不会替你/);
    expect(text(), '没给真正的报名去处').toContain('入学申请表');

    const go = byText(/入学申请表/);
    expect(go, '没有去入学申请表的入口').not.toBeNull();
    await click(go, '去填入学申请表');
    expect(onOpenAdmission, '按钮点了却没把人送过去').toHaveBeenCalledTimes(1);
  });

  it('☐ 取消只是关掉弹窗（护栏）', async () => {
    await mount();
    await click(byText(/申请学习/), '申请学习');
    const close = byText(/取消|知道了/);
    await click(close, '取消');
    expect(text()).not.toContain('申请加入课程');
    expect(onUpdateCourse).not.toHaveBeenCalled();
    expect(onOpenAdmission).not.toHaveBeenCalled();
  });
});
