import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FileText } from 'lucide-react';

/**
 * 图书馆收藏：**换个人登录，上一个人收藏的书还在不在星星上**。
 *
 * ## 这一份数据是什么
 *
 * `services/libraryFavorites` 是一份进程内共享状态（刻意不写 localStorage，
 * 理由写在那个模块开头：收藏是账号数据，本地模式下写盘会让人以为已经存好了）。
 * 图书馆的星星和「我的」页那个「收藏图书 N」读的是同一份。
 *
 * ## 问题
 *
 * 那份状态是**一个全局集合，不带身份**：
 *
 * ```
 * 甲登录 → 图书馆收藏《认识神》→ 退出
 * 乙登录 → 图书馆：那颗星still是填充的（aria-label 成了「取消收藏」）
 *          我的  ：「收藏图书」是 1 —— 乙从没收藏过任何东西
 * ```
 *
 * 没配后端时更是一路都补不回来：`seedFromServer([])` 刻意不覆盖本地那份
 * （那是为了不把用户刚点的收藏抹掉），于是甲留下的集合原样留给乙。
 *
 * 全程不连真实服务：书目/收藏接口一律替身，不碰真实账号。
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
];

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
/** 星星按钮：没收藏时 aria-label 是「收藏」，收藏了是「取消收藏」。 */
const star = () => host.querySelector('button[aria-label="收藏"], button[aria-label="取消收藏"]');
const starred = () => star()?.getAttribute('aria-label') === '取消收藏';

/** 登录某个人并打开图书馆（App 换人时走的就是 setScopedIdentity 这一步）。 */
const login = async (userId: string | null) => {
  setScopedIdentity(userId);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root.render(<LibraryView />); });
  await settle();
};
const logout = () => {
  act(() => root.unmount());
  host.remove();
  setScopedIdentity(null);
};

beforeEach(() => {
  localStorage.clear();
  resetFavorites();
  listBooksMock.mockReset(); listFavoritesMock.mockReset();
  toggleFavoriteMock.mockReset(); rolesMock.mockReset();
  listBooksMock.mockResolvedValue({ ok: true, data: serverBooks });
  listFavoritesMock.mockResolvedValue([]);
  toggleFavoriteMock.mockResolvedValue({ ok: true, data: { favorited: true } });
  rolesMock.mockResolvedValue(['student']);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  try { act(() => root.unmount()); } catch { /* 用例自己登出过 */ }
  host?.remove();
  setScopedIdentity(null);
  resetFavorites();
  vi.restoreAllMocks();
});

describe('图书馆收藏必须跟着账号走', () => {
  it('★ 甲收藏的书，乙登录之后不该还亮着', async () => {
    await login('userA');
    expect(starred(), '起手就不该是收藏状态').toBe(false);
    await act(async () => { star()!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(starred(), '甲点了收藏却没亮').toBe(true);
    logout();

    await login('userB');

    expect(starred(), '乙看见了甲收藏的书').toBe(false);
    expect(getFavorites().size, '「我的」页那个「收藏图书 N」读的是同一份').toBe(0);
  });

  it('★ 没有身份时（未登录）不显示任何人的收藏', async () => {
    await login('userA');
    await act(async () => { star()!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    logout();

    await login(null);

    expect(starred(), '登出之后还亮着上一个人的收藏').toBe(false);
    expect(getFavorites().size).toBe(0);
  });

  it('☐ 同一个人回来还在（护栏：不是把功能砍掉了事）', async () => {
    await login('userA');
    await act(async () => { star()!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    logout();

    await login('userA');

    expect(starred(), '甲自己回来，收藏不该凭空消失').toBe(true);
    expect(getFavorites().size).toBe(1);
  });
});

describe('异步回来时人已经换了', () => {
  /** 手动控制什么时候回应。 */
  const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
  };

  it('★ 甲点收藏、服务端回应期间换成乙：不许把这次结果落到乙头上', async () => {
    const d = deferred<{ ok: true; data: { favorited: boolean } }>();
    toggleFavoriteMock.mockReturnValue(d.promise);

    await login('userA');
    await act(async () => { star()!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(starred(), '甲点下去先乐观亮起').toBe(true);

    setScopedIdentity('userB');                       // 还没回应就换了人
    await act(async () => { d.resolve({ ok: true, data: { favorited: true } }); await Promise.resolve(); });

    expect(getFavorites().size, '甲那次收藏落到了乙头上').toBe(0);
    expect(starred(), '乙的界面上亮着甲那次收藏').toBe(false);
  });

  it('★ 收藏列表晚回：甲的列表不许灌进乙的桶', async () => {
    const d = deferred<string[]>();
    listFavoritesMock.mockReturnValue(d.promise);

    await login('userA');                              // 列表还挂着
    setScopedIdentity('userB');
    await act(async () => { d.resolve(['b1']); await Promise.resolve(); });

    expect(getFavorites().size, '甲的收藏列表灌进了乙的桶').toBe(0);
    expect(starred(), '乙的界面上亮着甲的收藏').toBe(false);
  });
});
