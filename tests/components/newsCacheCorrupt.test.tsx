import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';
import Dashboard from '../../components/Dashboard';
import AnnouncementsView from '../../components/AnnouncementsView';
import { readNewsCache, NEWS_CACHE_KEY } from '../../services/newsFeed';
import type { NewsItem } from '../../types';

vi.mock('../../services/announcementsService', () => ({
  createAnnouncement: () => Promise.resolve({ ok: false, reason: 'not-configured' }),
  deleteAnnouncement: () => Promise.resolve({ ok: false, reason: 'not-configured' }),
}));
vi.mock('../../services/supabaseAuth', () => ({ fetchRoles: () => Promise.resolve(['student']) }));

/**
 * 畸形本机公告缓存 —— 会不会把首页/公告页整块打白。
 *
 * ## 复现的是什么
 *
 * `readNewsCache` 只看了 `Array.isArray`，就把内容当成 `NewsItem[]` 交出去。
 * 而下游是照着真 NewsItem 写的：
 *
 * ```
 * AnnouncementsView:83   item.title.toLowerCase()     ← 每次渲染都跑，不只搜索时
 * Dashboard 行           news.id / news.title
 * GlobalSearch:150       hit(n.title, n.content)      ← f.toLowerCase()
 * ```
 *
 * 合法 JSON、错误结构就够了：`[null]` 取 `.title` 抛 TypeError；
 * `[{title: 12}]` 调 `.toLowerCase` 抛 TypeError；`{title: {}}` 当 React 子节点
 * 直接 "Objects are not valid as a React child"。这三条都会让整棵树渲染失败，
 * 用户看到的是白屏 —— 而缓存是 App 冷启动第一件事，白的是首屏。
 *
 * 缓存里为什么会有畸形内容：旧版本把示例和真公告写同一个 key、写一半被打断、
 * 别的标签页写坏、用户自己改过 —— 来源不重要，**读的一方不能假设它是对的**。
 *
 * ## 本测试的边界
 *
 * 全程用注入的假 Storage，**不读也不写用户真实 localStorage**；
 * 不连后端、不碰真实身份。
 */

/** 只读的假 Storage：塞一段原始字节进去，看 readNewsCache 怎么处置。 */
const storeWith = (raw: string) => {
  const map = new Map<string, string>([[NEWS_CACHE_KEY, raw]]);
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
    raw: map,
  };
};

const SAMPLE: NewsItem[] = [
  { id: 'n1', title: '示例公告一', date: '2026-09-01', type: 'Notice', content: 'a' },
  { id: 'n2', title: '示例公告二', date: '2026-09-02', type: 'Event', content: 'b' },
];

/** v1：旧版本写下的裸数组。 */
const v1 = (items: unknown) => JSON.stringify(items);
/** v2：本模块自己写下的信封。 */
const v2 = (items: unknown) => JSON.stringify({ v: 2, origin: 'server', items });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  try { act(() => root.unmount()); } catch { /* 渲染已经崩了就没什么可卸的 */ }
  host.remove();
});

/** 渲染首页；崩了就返回那个错误，不让它冒泡成测试框架的堆栈。 */
const renderDashboard = (items: NewsItem[]): unknown => {
  try {
    act(() => {
      root.render(
        <Dashboard
          onViewChange={() => {}}
          newsItems={items}
          setNewsItems={() => {}}
          newsStatus={{ source: 'local', reason: 'unavailable', origin: 'unknown' }}
        />,
      );
    });
    return null;
  } catch (e) { return e; }
};

/** 渲染公告页（含搜索路径：filteredNews 每次渲染都会走 title.toLowerCase）。 */
const renderAnnouncements = (items: NewsItem[]): unknown => {
  try {
    act(() => {
      root.render(
        <AnnouncementsView
          onBack={() => {}}
          newsItems={items}
          setNewsItems={() => {}}
          feedStatus={{ source: 'local', reason: 'unavailable', origin: 'unknown' }}
        />,
      );
    });
    return null;
  } catch (e) { return e; }
};

/** 走完整条真实路径：原始字节 → readNewsCache → 两个界面。 */
const bothViewsFrom = (raw: string) => {
  const loaded = readNewsCache(SAMPLE, storeWith(raw));
  const a = renderDashboard(loaded.items);
  act(() => root.unmount());
  root = createRoot(host);
  const b = renderAnnouncements(loaded.items);
  return { loaded, dashboardError: a, announcementsError: b };
};

/* React 渲染失败时会往 console.error 里吐一大段；测试里不需要看。 */
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('畸形缓存 · 不许打白首页或公告页', () => {
  const corrupt: Array<[string, string]> = [
    ['条目是 null', v1([null])],
    ['条目是 undefined 占位（JSON 里是 null）', v1([null, null])],
    ['条目是字符串', v1(['一条公告'])],
    ['条目是数字', v1([42])],
    ['条目是布尔', v1([true])],
    ['条目是数组', v1([[]])],
    ['缺 title', v1([{ id: 'x', date: '2026-01-01', type: 'Notice' }])],
    ['缺 id', v1([{ title: '有标题没 id', date: '2026-01-01', type: 'Notice' }])],
    ['title 是数字', v1([{ id: 'x', title: 12, date: '2026-01-01', type: 'Notice' }])],
    ['title 是对象', v1([{ id: 'x', title: { zh: '对象标题' }, date: '2026-01-01', type: 'Notice' }])],
    ['title 是数组', v1([{ id: 'x', title: ['a'], date: '2026-01-01', type: 'Notice' }])],
    ['content 是对象', v1([{ id: 'x', title: '正常标题', content: { body: 'x' }, date: '2026-01-01', type: 'Notice' }])],
    ['date 是对象', v1([{ id: 'x', title: '正常标题', date: { y: 2026 }, type: 'Notice' }])],
    ['id 是对象', v1([{ id: { a: 1 }, title: '正常标题', date: '2026-01-01', type: 'Notice' }])],
    ['v2 信封里同样的坏条目', v2([null, { id: 'x', title: 12 }, { title: { zh: 'x' } }])],
    ['v2 信封里 items 混了对象字段', v2([{ id: 'ok', title: '正常', date: '2026-01-01', type: 'Notice', content: { a: 1 } }])],
  ];

  for (const [name, raw] of corrupt) {
    it(`★ ${name}：两个界面都不崩`, () => {
      const r = bothViewsFrom(raw);
      expect(r.dashboardError).toBeNull();
      expect(r.announcementsError).toBeNull();
    });
  }
});

describe('畸形缓存 · 处置要诚实', () => {
  it('★ 好坏混在一起：好的留下，坏的丢掉，不给坏的编内容', () => {
    const raw = v1([
      null,
      { id: 'good-1', title: '教务处：真公告', date: '2026-09-10', type: 'Notice', content: '正文' },
      { id: 'bad', title: 12 },
      { id: 'good-2', title: '图书馆闭馆', date: '2026-09-11', type: 'Urgent' },
    ]);
    const { loaded } = bothViewsFrom(raw);
    expect(loaded.items.map(i => i.title)).toEqual(['教务处：真公告', '图书馆闭馆']);
    // 坏条目不许被补成一条「看起来正常」的公告
    expect(loaded.items.some(i => i.id === 'bad')).toBe(false);
  });

  it('★ 全是坏条目：不等于「学院没有公告」—— 退回内置示例并标 sample', () => {
    const { loaded } = bothViewsFrom(v1([null, 42, { title: 12 }]));
    expect(loaded.origin).toBe('sample');
    expect(loaded.items).toEqual(SAMPLE);
  });

  it('★ 存的就是空数组：这是「一条都没有」，不是坏数据，不许换成示例', () => {
    const v2empty = readNewsCache(SAMPLE, storeWith(v2([])));
    expect(v2empty.items).toEqual([]);
    expect(v2empty.origin).toBe('cache');

    const v1empty = readNewsCache(SAMPLE, storeWith(v1([])));
    expect(v1empty.items).toEqual([]);
    expect(v1empty.origin).toBe('unknown');
  });

  it('★ 来源语义不因清洗而改变', () => {
    const mixed = [{ id: 'a', title: '真公告', date: '2026-09-01', type: 'Notice' }, null];
    expect(readNewsCache(SAMPLE, storeWith(v2(mixed))).origin).toBe('cache');
    expect(readNewsCache(SAMPLE, storeWith(v1(mixed))).origin).toBe('unknown');
  });

  it('★ 原始字节一个都不动：不回填、不删除、不修好了写回去', () => {
    const raw = v1([null, { id: 'x', title: 12 }]);
    const store = storeWith(raw);
    readNewsCache(SAMPLE, store);
    expect(store.raw.get(NEWS_CACHE_KEY)).toBe(raw);
  });

  it('★ 正常内容原样通过：中文 / 韩文 / emoji / 长标题', () => {
    const items = [
      { id: 'zh', title: '2026年春季学期选课通知', date: '2026-09-01', type: 'Notice', content: '各位同学：' },
      { id: 'ko', title: '아시아 선교 신학원 공지', date: '2026-09-02', type: 'Event', content: '안녕하세요' },
      { id: 'emoji', title: '🙏 全球宣教大会 · 线上直播 🎉', date: '2026-09-03', type: 'Urgent', content: '哈利路亚！🙌' },
    ];
    const { loaded, dashboardError, announcementsError } = bothViewsFrom(v2(items));
    expect(dashboardError).toBeNull();
    expect(announcementsError).toBeNull();
    expect(loaded.items).toEqual(items);
    expect(host.textContent).toContain('아시아 선교 신학원 공지');
    expect(host.textContent).toContain('🙏 全球宣教大会 · 线上直播 🎉');
  });

  it('★ date / content 缺失或类型不对：留下公告本身，不编一个日期出来', () => {
    const raw = v1([{ id: 'x', title: '标题是好的', date: { y: 2026 }, type: 'Notice', content: { a: 1 } }]);
    const { loaded } = bothViewsFrom(raw);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0].title).toBe('标题是好的');
    expect(loaded.items[0].date).toBe('');          // 不显示，而不是编一个
    expect(loaded.items[0].content).toBeUndefined(); // 公告页会说「暂未录入通告详情」
  });
});

describe('畸形缓存 · 搜索路径', () => {
  it('★ 公告页搜索框打字不会崩（filteredNews 走的就是 title.toLowerCase）', () => {
    const { loaded } = bothViewsFrom(v1([null, { id: 'x', title: 12 }, { id: 'ok', title: '真公告', date: '2026-09-01', type: 'Notice' }]));
    act(() => root.unmount());
    root = createRoot(host);
    const err = renderAnnouncements(loaded.items);
    expect(err).toBeNull();
    const input = [...host.querySelectorAll('input')]
      .find(e => (e.getAttribute('placeholder') || '').includes('搜寻')) as HTMLInputElement | undefined;
    expect(input).not.toBeUndefined();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    let thrown: unknown = null;
    try {
      act(() => { setter.call(input!, '公告'); input!.dispatchEvent(new Event('input', { bubbles: true })); });
    } catch (e) { thrown = e; }
    expect(thrown).toBeNull();
    expect(host.textContent).toContain('真公告');
  });
});
