import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FileText } from 'lucide-react';

const listBooksMock = vi.fn();
vi.mock('../../../services/libraryService', () => ({
  listBooks: (...a: unknown[]) => listBooksMock(...a),
  listFavorites: async () => [],
  toggleFavorite: async () => ({ ok: true, data: true }),
}));
vi.mock('../../../services/geminiService', () => ({
  generateTheologicalResponse: async () => ({ ok: false, reason: 'not-configured' }),
  aiFailed: (a: { ok?: boolean }) => a.ok !== true,
}));
vi.mock('../../../services/supabaseAuth', () => ({ fetchRoles: async () => ['student'] }));

import LibraryView from '../../../components/LibraryView';

/**
 * 图书馆顶上那两个数字。
 *
 * ```
 * 「访问超过 5,000 份神学学术资源」   写死的。这个 App 里没有 5,000 份东西，
 *                                    也没有任何地方数得出这个数
 * 「{counts[...]}+ 册」              真实数量后面加了个「+」，于是
 *                                    一本书都没有时显示「0+ 册」——
 *                                    既不通，又暗示「不止这些」
 * ```
 *
 * 书目拿不到时下面已经有一条横幅说「以下是示例条目，不是学院书目」（上一轮加的），
 * 可顶上仍然挂着 5,000 —— 同一屏自己打自己。
 *
 * 处置：标语不再报数；册数按实数显示，没有就说没有。示例条目那条横幅不动。
 *
 * 本机 fixture：服务层替身，不连后端。
 */

const book = (id: string, category: string) => ({
  id, title: `书 ${id}`, author: '作者', category, description: '', type: '电子书', icon: FileText,
});

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const mount = async () => { act(() => { root.render(<LibraryView />); }); await settle(); };

beforeEach(() => {
  /* 书目现在会缓存到本机（services/libraryCatalogCache）——
     用例之间必须清掉，否则上一条存下的书目会顶掉下一条要验的「回落到示例」。 */
  localStorage.clear();
  listBooksMock.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('图书馆的数字要数得出来', () => {
  it('★ 顶上不再写死「5,000 份」', async () => {
    listBooksMock.mockResolvedValue({ ok: true, data: [book('b1', '神学藏书')] });
    await mount();
    expect(text()).not.toContain('5,000');
    expect(text()).not.toContain('5000');
  });

  it('★ 册数按实数显示，不加「+」', async () => {
    listBooksMock.mockResolvedValue({
      ok: true,
      data: [book('b1', '神学藏书'), book('b2', '神学藏书'), book('b3', '宣教资料库')],
    });
    await mount();
    expect(text()).toContain('2 册');
    expect(text()).toContain('1 册');
    expect(text()).not.toContain('+ 册');
  });

  it('★ 一本都没有就说暂无，不写「0+ 册」', async () => {
    listBooksMock.mockResolvedValue({ ok: true, data: [] });
    await mount();
    expect(text()).not.toContain('0+ 册');
    expect(text()).toContain('暂无');
  });

  it('★ 示例条目那条横幅照旧（上一轮加的，不动它）', async () => {
    listBooksMock.mockResolvedValue({ ok: false, reason: 'unavailable', status: 503 });
    await mount();
    expect(host.querySelector('[data-testid="catalog-status"]')).not.toBeNull();
    expect(text()).toContain('不是学院书目');
  });
});
