// @vitest-environment node
/**
 * U-04 用词统一后的「退出登录」：只留「我的 → 设置」里那一个。
 *
 * 原来「我的」页底部还有一个大红按钮叫「退出神学院平台」，同一件事两个名字、两个地方。
 * 统一叫「退出登录」后两处同名，界面流程脚本 verify-modal-layering 判断「设置弹窗关掉了」
 * 用的就是页面上不再有「退出登录」——留着底部那个，弹窗关了也算没关。
 * 撤回：把 ProfileView 底部的按钮加回来即可（文字用「退出登录」，并同步改那个脚本的判断）。
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

describe('退出登录', () => {
  it('「我的」页只有设置里一个入口，叫「退出登录」', () => {
    const src = fs.readFileSync('components/ProfileView.tsx', 'utf8');
    expect(src.match(/onClick=\{onLogout\}/g)?.length).toBe(1);
    expect(src).toMatch(/onClick=\{onLogout\}[^>]*>退出登录</);
    expect(src).not.toContain('退出神学院平台');
  });
});
