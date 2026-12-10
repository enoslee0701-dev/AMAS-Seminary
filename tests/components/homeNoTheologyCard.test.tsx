import { describe, it, expect } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import '../../i18n';
import Dashboard from '../../components/Dashboard';

/**
 * Enos 2026-12-10：首页不要放「定制化神学 · 12 项事奉倾向」那块大卡（倾向人物图扇形 +「测试我的专属定位」），
 * 「我的」里有「我的事奉倾向」就够了。
 *
 *   首页：大卡没有；快捷入口那一格「定制化神学」不算板块，留着。
 *   我的：「我的事奉倾向」还在，点进去是定制化神学。
 */

const render = () =>
  renderToStaticMarkup(
    <Dashboard onViewChange={() => {}} onOpenCollegeItem={() => {}} onOpenCoursePath={() => {}} newsItems={[]} setNewsItems={() => {}} />,
  );

describe('首页不放事奉倾向大卡', () => {
  it('★ 首页没有那块大卡', () => {
    const html = render();
    for (const gone of ['AMAS CHRISTIAN PROFILE', '认识你的事奉倾向', '开启专属成长路径', '测试我的专属定位', '看见你的优势组合']) {
      expect(html, gone).not.toContain(gone);
    }
  });

  it('快捷入口的「定制化神学」还在', () => {
    expect(render()).toContain('发现你的 12 项事奉倾向');
  });

  it('「我的」里有「我的事奉倾向」，点进去是定制化神学', () => {
    const src = readFileSync(resolve(__dirname, '../../components/ProfileView.tsx'), 'utf8');
    expect(src).toContain('我的事奉倾向');
    expect(src).toContain('go(ViewState.CUSTOM_THEOLOGY)');
  });
});
