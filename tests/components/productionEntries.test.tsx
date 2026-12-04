// @vitest-environment happy-dom
/**
 * 正式版里，点了一定不成的入口不出现（方案 三-3 · S0-10 S0-12）。
 *
 *   改密码        后端旧端点已移除，新的还没接
 *   编辑课程目录   目录归官网一侧管理（D-43），App 的写入一律 501
 *   学员登录演示框 输入框不能用，点了弹「这是一个演示版」
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';

vi.mock('../../services/features', () => ({
  features: {
    chat: false, samples: false, aiPastor: false, adminShortcut: false,
    languageSwitch: false, passwordChange: false, courseEditing: false, privacyToggles: false,
  },
}));
vi.mock('../../services/coursesService', () => ({
  listCourseFiles: async () => ({ ok: true, data: [] }),
  listMyProgress: async () => ({ ok: true, data: {} }),
  isBackendConfigured: () => false,
}));
vi.mock('../../services/supabaseAuth', () => ({ fetchRoles: async () => [] }));
vi.mock('../../services/friendsService', () => ({ listFriends: async () => ({ ok: false, reason: 'not-configured' }) }));

import CourseDetailView from '../../components/CourseDetailView';
import ProfileView from '../../components/ProfileView';
import { RestrictedAccessView } from '../../components/College/shared/SectionHeader';
import { SCHOOL } from '../../content/school';

let host: HTMLDivElement; let root: Root;
const text = () => document.body.textContent || '';
const mount = async (el: React.ReactElement) => {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(el); await Promise.resolve(); });
};
const click = async (sel: string) => {
  const el = document.querySelector(sel);
  if (!el) throw new Error(`找不到 ${sel}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await Promise.resolve(); });
};
afterEach(() => { act(() => root.unmount()); host.remove(); });

const admin = { id: 'u1', name: '林安', role: 'admin' };

describe('正式版不留走不通的入口', () => {
  it('★ 管理员在课程详情里看不到「编辑课程」', async () => {
    const course = { id: 'c1', title: '系统神学', instructor: '老师', category: '', progress: 0, totalLessons: 1, completedLessons: 0, thumbnail: '' } as any;
    await mount(<CourseDetailView course={course} onUpdateCourse={() => {}} onBack={() => {}} userRole="admin" />);
    await click('button[aria-label="更多操作"]');
    expect(text()).toContain('收藏课程');
    expect(text()).not.toContain('编辑课程');
  });

  it('★ 个人页没有「课程管理」，设置里没有改密码表单，说明找谁', async () => {
    await mount(<ProfileView user={admin as any} favoriteCourseIds={[]} onLogout={() => {}} onNavigate={() => {}} />);
    expect(text()).toContain('图书管理');
    expect(text()).not.toContain('课程管理');
    await click('button[aria-label="设置"]');
    expect([...document.querySelectorAll('button')].some(b => b.textContent?.trim() === '修改密码')).toBe(false);
    expect(text()).toContain('要修改密码，请联系教务处');
  });

  it('★ 隐私设置里没有拨了不起作用的开关，有导出资料和资料说明', async () => {
    await mount(<ProfileView user={admin as any} favoriteCourseIds={[]} onLogout={() => {}} onNavigate={() => {}} />);
    await click('button[aria-label="设置"]');
    const row = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('隐私设置'))!;
    await act(async () => { row.click(); });
    expect(text()).not.toMatch(/允许私信|显示在线状态|公开学习进度/);
    expect(text()).toContain('导出我的资料');
    expect(text()).toContain('App 会保存哪些资料');
  });

  it('★ 成绩与评教说明还没接通，不放假的登录框', async () => {
    await mount(<RestrictedAccessView onBack={() => {}} selectedItem="成绩确认" />);
    expect(document.querySelector('input')).toBeNull();
    expect(text()).toContain('还没有接通');
    expect(text()).toContain(SCHOOL.email);
  });
});
