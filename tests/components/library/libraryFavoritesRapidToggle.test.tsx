import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FileText } from 'lucide-react';

/**
 * 同一个人**连着快点**同一本书的收藏：晚回来的那一次会不会盖掉后一次操作。
 *
 * 上一包把收藏按账号分了桶，只管「换人」。这里管的是**同一个账号内部**的先后：
 *
 * ```
 * 点收藏      乐观点亮 → 发请求 #1
 * 立刻取消    乐观熄灭 → 发请求 #2
 * #2 先回     对账：熄灭（对的，这是用户最后一次操作）
 * #1 后回     失败 → 回滚是「再翻一次」→ 又亮了
 *             成功 → 对账按 #1 的结果写 → 又亮了
 * ```
 *
 * 两条都是**用较早那次的结果盖掉较新的操作**。回包里没有版本，
 * 回滚也不看现在是不是还轮得到自己。
 *
 * 全程替身，不连真实服务、不碰真实账号。
 */

const listBooksMock = vi.fn();
const listFavoritesMock = vi.fn();
const toggleFavoriteMock = vi.fn();
const rolesMock = vi.fn();

vi.mock('../../../services/libraryService', () => ({
  listBooks: (...a: unknown[]) => listBooksMock(...a),
  listFavorites: (...a: unknown[]) => listFavoritesMock(...a),
  toggleFavorite: (...a: unknown[]) => toggleFavoriteMock(...a),
}));
vi.mock('../../../services/supabaseAuth', () => ({
  fetchRoles: () => rolesMock(),
}));

import LibraryView from '../../../components/LibraryView';
import { setScopedIdentity } from '../../../services/scopedLocalStore';
import { getFavorites, resetFavorites } from '../../../services/libraryFavorites';

const serverBooks = [
  { id: 'b1', title: '认识神', author: '巴刻', category: '神学藏书', description: '', type: '电子书', icon: FileText },
  { id: 'b2', title: '基督教要义', author: '加尔文', category: '神学藏书', description: '', type: '电子书', icon: FileText },
];

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};

/** 某本书那一行的星星按钮（同一张卡片里找）。 */
const cardOf = (title: string) =>
  [...host.querySelectorAll('div')].filter(d => (d.textContent || '').includes(title)
    && d.querySelector('button[aria-label="收藏"], button[aria-label="取消收藏"]')).pop() || null;
const starOf = (title: string) =>
  cardOf(title)?.querySelector('button[aria-label="收藏"], button[aria-label="取消收藏"]') || null;
const litFor = (title: string) => starOf(title)?.getAttribute('aria-label') === '取消收藏';
const tap = async (title: string) => {
  const b = starOf(title);
  if (!b) throw new Error(`找不到《${title}》的星星`);
  await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  return { promise: new Promise<T>(r => { resolve = r; }), resolve: (v: T) => resolve(v) };
};

beforeEach(async () => {
  localStorage.clear();
  resetFavorites();
  listBooksMock.mockReset(); listFavoritesMock.mockReset();
  toggleFavoriteMock.mockReset(); rolesMock.mockReset();
  listBooksMock.mockResolvedValue({ ok: true, data: serverBooks });
  listFavoritesMock.mockResolvedValue([]);
  rolesMock.mockResolvedValue(['student']);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setScopedIdentity('userA');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root.render(<LibraryView />); });
  await settle();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setScopedIdentity(null);
  resetFavorites();
  vi.restoreAllMocks();
});

describe('同一个账号连着快点：晚回来的不许盖掉后一次操作', () => {
  it('★ 先收藏再取消，第一次请求失败且晚回：不许把已经取消的又点亮', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');                       // #1 收藏
    expect(litFor('认识神')).toBe(true);
    await tap('认识神');                       // #2 取消
    expect(litFor('认识神')).toBe(false);

    await act(async () => { d2.resolve({ ok: true, data: { favorited: false } }); await Promise.resolve(); });
    expect(litFor('认识神'), '#2 回来之后就该是取消状态').toBe(false);

    await act(async () => { d1.resolve({ ok: false, reason: 'network' }); await Promise.resolve(); });

    expect(litFor('认识神'), '第一次的失败回滚把后一次的取消盖掉了').toBe(false);
    expect(getFavorites().has('b1'), '状态层也被盖回了收藏').toBe(false);
  });

  it('★ 先收藏再取消，第一次请求成功且晚回：不许按旧结果对账', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');                       // #1 收藏
    await tap('认识神');                       // #2 取消

    await act(async () => { d2.resolve({ ok: true, data: { favorited: false } }); await Promise.resolve(); });
    await act(async () => { d1.resolve({ ok: true, data: { favorited: true } }); await Promise.resolve(); });

    expect(litFor('认识神'), '第一次的成功结果盖掉了后一次的取消').toBe(false);
    expect(getFavorites().has('b1')).toBe(false);
  });

  it('☐ 两本不同的书各点各的：互不影响（护栏）', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');                       // b1 收藏
    await tap('基督教要义');                   // b2 收藏

    await act(async () => { d2.resolve({ ok: true, data: { favorited: true } }); await Promise.resolve(); });
    await act(async () => { d1.resolve({ ok: false, reason: 'network' }); await Promise.resolve(); });

    expect(litFor('基督教要义'), 'b1 的失败把 b2 一起熄了').toBe(true);
    expect(litFor('认识神'), 'b1 自己失败了就该回到没收藏').toBe(false);
  });
});

describe('失败之后回到哪里', () => {
  it('☐ 连点两次、两次都失败：两次乐观翻转都要撤干净，回到最初（修前也绿 —— 盯的是新机制别把它弄坏）', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');                       // #1 收藏
    await tap('认识神');                       // #2 取消

    await act(async () => { d1.resolve({ ok: false, reason: 'network' }); await Promise.resolve(); });
    await act(async () => { d2.resolve({ ok: false, reason: 'network' }); await Promise.resolve(); });

    expect(litFor('认识神'), '两次都没送到服务端，星星却亮着').toBe(false);
    expect(getFavorites().has('b1')).toBe(false);
  });

  it('☐ 先收藏成功、再取消失败：回到服务端确认过的「已收藏」，不是回到最初', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');
    await act(async () => { d1.resolve({ ok: true, data: { favorited: true } }); await Promise.resolve(); });
    expect(litFor('认识神')).toBe(true);

    await tap('认识神');                       // 取消
    await act(async () => { d2.resolve({ ok: false, reason: 'unavailable' }); await Promise.resolve(); });

    expect(litFor('认识神'), '取消没成，却把服务端已确认的收藏也抹了').toBe(true);
    expect(getFavorites().has('b1')).toBe(true);
  });

  it('☐ 单次失败照旧回到点之前（护栏：没把原来的回滚弄丢）', async () => {
    toggleFavoriteMock.mockResolvedValue({ ok: false, reason: 'network' });
    await tap('认识神');
    await settle();
    expect(litFor('认识神')).toBe(false);
    expect((host.textContent || '')).toContain('连不上服务器');
  });
});
