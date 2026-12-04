import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

const flags = { samples: false };
vi.mock('../../services/features', () => ({ features: { get samples() { return flags.samples; } } }));

import Dashboard from '../../components/Dashboard';
import { initialNews } from '../../services/newsFeed';
import { describeFeed } from '../../services/newsFeed';
import { writeLibraryCache } from '../../services/libraryCatalogCache';

const SAMPLE = [{ id: 'n1', title: '示例公告', date: '2026-01-01', type: 'Notice' as const }];
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  flags.samples = false;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const mount = () => act(async () => {
  root.render(<Dashboard onViewChange={() => {}} newsItems={[]} setNewsItems={() => {}} />);
});

describe('正式版首页没有示例内容', () => {
  it('公告：没取到过就是空的，不拿示例顶上', () => {
    expect(initialNews(SAMPLE, false)).toEqual({ items: [], origin: 'none' });
    expect(initialNews(SAMPLE, true)).toEqual({ items: SAMPLE, origin: 'sample' });
    localStorage.setItem('amas_news', JSON.stringify(SAMPLE));   // 旧版本把示例存进了缓存
    expect(initialNews(SAMPLE, false)).toEqual({ items: [], origin: 'none' });
  });

  it('公告没取到时只说原因，不提不存在的「以下公告」', () => {
    expect(describeFeed({ source: 'loading', origin: 'none' })).toBeNull();
    const n = describeFeed({ source: 'local', reason: 'network', origin: 'none' });
    expect(n?.text).not.toContain('以下公告');
    expect(n?.text).toContain('加载公告');
    expect(n?.canRetry).toBe(true);
  });

  it('图书馆精选：没有书就不出现，有书就列真书', async () => {
    await mount();
    expect(host.textContent).not.toContain('图书馆精选');
    expect(host.textContent).not.toContain('早期教父著作集');
    act(() => root.unmount()); root = createRoot(host);

    writeLibraryCache([{ id: 'b1', title: '认识神', author: '巴刻', type: '电子书' }]);
    await mount();
    expect(host.textContent).toContain('图书馆精选');
    expect(host.textContent).toContain('认识神');
    expect(host.textContent).not.toContain('早期教父著作集');
  });
});
