import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  writeLibraryCache, readLibraryCache, cacheDateText, LIBRARY_CACHE_KEY,
} from '../../services/libraryCatalogCache';

/**
 * 图书馆书目的本机缓存。
 *
 * 课程目录与公告都留了上次拿到的真内容，图书馆没有 —— 离线 / 503 时界面只剩
 * 源码里那 6 本示例书，学员在线时看过的整馆书目一条都不剩。
 *
 * 这一层只搬书目（公共信息），个人收藏在别处按账号分桶，这里一个字不碰。
 */

const BOOKS = [
  { id: 'b1', title: '认识神', author: '巴刻', category: '神学藏书' },
  { id: 'b2', title: '宣教中的上帝', author: '莱特', category: '宣教资料库' },
];

beforeEach(() => { localStorage.clear(); });
afterEach(() => { localStorage.clear(); });

describe('图标不进缓存（否则读回来渲染直接炸）', () => {
  /* Book 上挂着一个 lucide 组件；JSON.stringify 之后只剩 {}，
     再拿去 <book.icon /> 就是 Element type is invalid 白屏。
     —— 这条是组件用例先炸出来的，补在这一层钉住。 */
  const Icon = () => null;

  it('★ 存的时候摘掉 icon', () => {
    writeLibraryCache(BOOKS.map(b => ({ ...b, icon: Icon })));
    const raw = JSON.parse(localStorage.getItem(LIBRARY_CACHE_KEY)!);
    expect(Object.keys(raw.books[0])).not.toContain('icon');
  });

  it('★ 读回来由调用方按 type 重新配', () => {
    writeLibraryCache([{ id: 'b9', title: '有声的那本', type: '有声书' }]);
    const back = readLibraryCache<{ id: string; title: string; type?: string; icon?: unknown }>(
      b => ({ ...b, icon: Icon }),
    );
    expect(back!.books[0].icon).toBe(Icon);
  });
});

describe('存下来、读回去', () => {
  it('★ 存了就读得回来，带上是什么时候的那一份', () => {
    expect(writeLibraryCache(BOOKS, () => '2026-09-13T01:02:03.000Z')).toBe(true);
    const back = readLibraryCache<typeof BOOKS[number]>();
    expect(back!.books.map(b => b.title)).toEqual(['认识神', '宣教中的上帝']);
    expect(cacheDateText(back!.fetchedAt)).toBe('2026-09-13');
  });

  it('★ 服务端确认的空目录要存得下（「成功空」≠「失败未知」）', () => {
    /* 监督在 4d56f4d 上指出：拒收空数组会让学院清空书目之后，
       下次离线重开又把旧目录复活。成功回的空就是已知事实，照存。
       失败那条路调用方本来就不会来写这一层。 */
    writeLibraryCache(BOOKS);
    expect(writeLibraryCache([])).toBe(true);
    expect(readLibraryCache()!.books).toHaveLength(0);
  });

  it('★ 存下来的空目录是「有缓存且为空」，不是「没有缓存」', () => {
    writeLibraryCache([]);
    const back = readLibraryCache();
    expect(back, '不能回 null —— 那会让界面回落到示例书').not.toBeNull();
    expect(back!.books).toEqual([]);
  });

  it('★ 没存过就是 null（调用方据此回落到示例）', () => {
    expect(readLibraryCache()).toBeNull();
  });

  it('★ 坏 JSON / 不是对象 / books 不是数组 —— 一律当没有，不崩', () => {
    for (const bad of ['{不是 JSON', '"字符串"', '{"books":"不是数组"}', '{"books":[{"nope":1}]}']) {
      localStorage.setItem(LIBRARY_CACHE_KEY, bad);
      expect(readLibraryCache()).toBeNull();
    }
  });

  it('★ 条目形状不对的挑掉，剩下的照常用', () => {
    localStorage.setItem(LIBRARY_CACHE_KEY, JSON.stringify({
      books: [{ id: 'b1', title: '认识神' }, { nope: true }, { id: 'b3' }],
      fetchedAt: '2026-09-13T00:00:00.000Z',
    }));
    expect(readLibraryCache()!.books).toHaveLength(1);
  });

  it('★ 写不进去（配额满 / 隐私模式）如实返回 false', () => {
    /* happy-dom 里直接给实例或原型赋值都盖不住 setItem（Proxy），
       用 vi.spyOn（走 defineProperty）才拦得到。 */
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation((k: string) => {
      if (k === LIBRARY_CACHE_KEY) throw new Error('quota');
    });
    try {
      expect(writeLibraryCache(BOOKS)).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('★ 没有时间戳的旧缓存也能用，只是说不出是哪天的', () => {
    localStorage.setItem(LIBRARY_CACHE_KEY, JSON.stringify({ books: BOOKS }));
    const back = readLibraryCache<typeof BOOKS[number]>();
    expect(back!.books).toHaveLength(2);
    expect(cacheDateText(back!.fetchedAt)).toBe('');
  });
});
