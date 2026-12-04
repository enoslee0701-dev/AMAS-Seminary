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
  [...document.querySelectorAll('div')].filter(d => (d.textContent || '').includes(title)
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
    expect((document.body.textContent || '')).toContain('连不上服务器');
  });
});

describe('两次都在途：先回的那次成功了，后回的那次没成（监督 9479 的序列）', () => {
  /**
   * ```
   * 点收藏    请求 #1 出发
   * 立刻取消  请求 #2 出发（#1 还在途）
   * #1 先回   成功，favorited: true —— 服务端**已经确认**这本书是收藏状态
   * #2 后回   unavailable 失败
   * ```
   *
   * 上一版：#1 因为 seq 旧直接 return，那份「服务端确认过」的事实被丢掉，
   * base 还停在最初的 false，于是 #2 一失败就回滚到 false ——
   * 把服务端已确认的收藏抹掉了。
   */
  it('★ 先回的成功要留下「服务端确认过」的落脚点，不许被后回的失败抹掉', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');                       // #1 收藏
    await tap('认识神');                       // #2 取消（#1 还在途）

    await act(async () => { d1.resolve({ ok: true, data: { favorited: true } }); await Promise.resolve(); });
    await act(async () => { d2.resolve({ ok: false, reason: 'unavailable', status: 503 }); await Promise.resolve(); });

    expect(litFor('认识神'), '服务端已确认的收藏被后一次的失败抹掉了').toBe(true);
    expect(getFavorites().has('b1')).toBe(true);
  });

  it('★ 结果不明（unavailable）不许说成「没有完成」', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');
    await tap('认识神');
    await act(async () => { d1.resolve({ ok: true, data: { favorited: true } }); await Promise.resolve(); });
    await act(async () => { d2.resolve({ ok: false, reason: 'unavailable', status: 503 }); await Promise.resolve(); });

    const t = document.body.textContent || '';
    expect(t, '结果不明却替服务器断言没做').not.toContain('没有完成');
    expect(t).toContain('是否已生效还不确定');
    expect(t).toContain('暂时不可用');
    expect(t, '要说清现在显示的是什么').toContain('服务器上一次确认过的状态');
  });

  it('★ 服务端明确拒了（403）才说「没有完成」，状态同样回到已确认的那个', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');
    await tap('认识神');
    await act(async () => { d1.resolve({ ok: true, data: { favorited: true } }); await Promise.resolve(); });
    await act(async () => { d2.resolve({ ok: false, reason: 'forbidden', status: 403 }); await Promise.resolve(); });

    const t = document.body.textContent || '';
    expect(t, '服务端明确拒了就该说没有完成').toContain('没有完成');
    expect(t, '确定没做就别说成不确定').not.toContain('是否已生效还不确定');
    expect(litFor('认识神'), '被拒之后该回到服务端确认过的已收藏').toBe(true);
  });

  /* 这一条修前也绿：甲那一趟回来时 seq 已经不是最新，写入又会被 owner 挡下。
     新加的显式身份判断是**防御性**的 —— 让「不改别人的落脚点」不依赖
     seq 恰好对不上这件事。标 ☐ 不算战果。 */
  it('☐ 在途期间换了账号：甲那一趟回来不许改乙的落脚点，也不许动乙的星星（护栏）', async () => {
    const d1 = deferred<any>(); const d2 = deferred<any>();
    toggleFavoriteMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    await tap('认识神');                       // 甲点了收藏，#1 在途
    await act(async () => { setScopedIdentity('userB'); });
    expect(litFor('认识神'), '换成乙之后不该亮着甲那次乐观翻转').toBe(false);

    await tap('认识神');                       // 乙自己点了一次，#2 在途
    await act(async () => { d1.resolve({ ok: true, data: { favorited: true } }); await Promise.resolve(); });
    await act(async () => { d2.resolve({ ok: false, reason: 'unavailable', status: 503 }); await Promise.resolve(); });

    expect(litFor('认识神'), '甲那次「服务端已确认」被当成了乙的落脚点').toBe(false);
    expect(getFavorites().has('b1')).toBe(false);
    setScopedIdentity('userA');
    expect(getFavorites().has('b1'), '甲自己那份不该被乙这一路改动').toBe(true);
    setScopedIdentity('userB');
  });
});
