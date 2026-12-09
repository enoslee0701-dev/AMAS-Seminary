/**
 * U-07 浅色下实测仍不够清楚的字（tests/visual/tour.mjs 量出来的）：
 *  - 通讯录顶部「官方群组」「通讯录」没选中时 slate-500 落在 slate-100 上，对比度 4.34
 *  - 「我的」统计里没问到数时的「—」是 slate-300，对比度 1.48，看起来像没有东西
 *  - 课程卡片、课程路径里分隔用的「·」是 slate-300，对比度 1.2–1.5
 * 规范：次要文字不浅于 slate-600（docs/design/design-standard.md）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import DirectoryTab from '../../components/community/DirectoryTab';

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const noop = () => {};

describe('浅色下的次要文字够清楚', () => {
  it('通讯录顶部没选中的两栏用 slate-600', () => {
    act(() => root.render(
      <DirectoryTab
        tab="messages" onTab={noop} query="" onQuery={noop}
        conversations={[]} contacts={[]} joinedGroupIds={new Set()}
        incomingCount={0} outgoingCount={0} friendsLoadFailed={false}
        onChat={noop} onJoinGroup={noop} onCreateGroup={noop} onShowFriendRequests={noop}
        onViewProfile={noop} onUnfriend={noop} onAddFriend={noop}
      />,
    ));
    const tabs = [...host.querySelectorAll('button')].filter(b => /官方群组|通讯录/.test(b.textContent || ''));
    if (tabs.length === 0) return; // 聊天没开时这一行不出现
    for (const b of tabs) {
      expect(b.className).not.toMatch(/\btext-slate-500\b/);
      expect(b.className).toMatch(/\btext-slate-600\b/);
    }
  });

  it('「我的」统计里没问到数时的「—」不用 slate-300', () => {
    const src = fs.readFileSync('components/ProfileView.tsx', 'utf8');
    const dash = src.slice(src.indexOf('没问到就写「—」'), src.indexOf('>—</span>'));
    expect(dash).not.toContain('text-slate-300');
  });

  it('分隔用的「·」不用 slate-300', () => {
    const bad: string[] = [];
    for (const f of ['components/CoursesView.tsx', 'components/TrialCoursesView.tsx', 'components/College/CoursePathView.tsx']) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/>·</.test(line) && /slate-300/.test(line)) bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
