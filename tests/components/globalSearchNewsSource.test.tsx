import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';
import GlobalSearch from '../../components/GlobalSearch';
import type { FeedStatus } from '../../services/newsFeed';
import type { NewsItem } from '../../types';

/**
 * 全局搜索里的公告 —— 来源标注。
 *
 * 这是同一个缺陷的**第三个入口**。首页预览和公告页都已经如实说明了公告的来源，
 * 而全局搜索读的是同一份 `newsItems`：拿不到真公告时它还是 `MOCK_NEWS`
 * （源码里写死的示例）。用户搜「选课」，搜出来一条「2026年春季学期选课通知」，
 * 点进去就是公告页 —— 界面没有任何地方告诉他这条根本不是学院发的。
 *
 * 搜索结果比首页预览更容易被当真：是我主动搜的，看起来就是「系统里有这条」。
 *
 * 措辞与另外两处共用 `services/newsFeed.ts` 的 describeFeed（ARCHITECTURE_RULES §10），
 * 不在这里另写一套。
 */

const NEWS: NewsItem[] = [
  { id: 'n1', title: '2026年春季学期选课通知', date: '2026-09-01', type: 'Notice', content: '各位同学：' },
  { id: 'n2', title: '全球宣教大会 - 线上直播', date: '2026-09-02', type: 'Event', content: '哈利路亚！' },
];

let host: HTMLDivElement;
let root: Root;

const mount = async (newsStatus?: FeedStatus) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <GlobalSearch
        courses={[]}
        newsItems={NEWS}
        newsStatus={newsStatus}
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
const note = () => document.querySelector('[data-testid="search-news-source"]');

/** 在搜索框里打字。 */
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

beforeEach(() => { /* 每条自己 mount */ });
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('全局搜索 · 公告来源', () => {
  it('★ 搜到的是内置示例时，必须当场说明不是学院发布的', async () => {
    await mount({ source: 'local', reason: 'unavailable', origin: 'sample' });
    await type('选课');
    expect(text()).toContain('2026年春季学期选课通知');   // 结果照常给
    expect(note()).not.toBeNull();
    expect(note()!.textContent).toContain('内置的示例内容');
    expect(note()!.textContent).toContain('不是学院发布的公告');
  });

  it('★ 上次从服务器取到的那份：说可能过期，不说成示例', async () => {
    await mount({ source: 'local', reason: 'network', origin: 'cache' });
    await type('选课');
    expect(note()!.textContent).toContain('上次从服务器取到的那份');
    expect(note()!.textContent).not.toContain('示例');
  });

  it('★ 来源不可考：说不确认', async () => {
    await mount({ source: 'local', reason: 'unavailable', origin: 'unknown' });
    await type('选课');
    expect(note()!.textContent).toContain('来源无法确认');
  });

  it('★ 真从服务端取到的：一个字都不多说', async () => {
    await mount({ source: 'server' });
    await type('选课');
    expect(text()).toContain('2026年春季学期选课通知');
    expect(note()).toBeNull();
  });

  it('老调用方不传 newsStatus：不凭空多一条提示', async () => {
    await mount(undefined);
    await type('选课');
    expect(note()).toBeNull();
  });

  it('★ 没搜到公告就不提公告的来源', async () => {
    /* 说明只跟着「屏幕上真的摆着公告」走。一条公告都没匹配到的时候
       还挂一句「以下公告不是刚取到的」，说的是不存在的东西。 */
    await mount({ source: 'local', reason: 'unavailable', origin: 'sample' });
    await type('这个词不会命中任何公告zzz');
    expect(note()).toBeNull();
  });

  it('★ 源码级：Dashboard 真的把来源传给了全局搜索', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/Dashboard.tsx', 'utf8');
    expect(src).toContain('newsStatus={newsStatus}');
  });
});
