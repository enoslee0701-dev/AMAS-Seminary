import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FileText } from 'lucide-react';

const listBooksMock = vi.fn();
const toggleFavoriteMock = vi.fn();
const flags = { samples: false };

vi.mock('../../../services/libraryService', () => ({
  listBooks: () => listBooksMock(),
  listFavorites: async () => [],
  toggleFavorite: (...a: unknown[]) => toggleFavoriteMock(...a),
}));
vi.mock('../../../services/supabaseAuth', () => ({ fetchRoles: async () => ['student'] }));
vi.mock('../../../services/features', () => ({ features: { get samples() { return flags.samples; } } }));
vi.mock('../../../services/libraryContent', async () => {
  const { parseBook } = await import('../../../services/libraryContent/parse');
  const real = await vi.importActual<typeof import('../../../services/libraryContent')>('../../../services/libraryContent');
  return {
    ...real,
    loadAppBooks: async () => [
      parseBook('b_small', '书名：小册子\n作者：学院编写\n\n# 第一章 开端\n第一章的正文。\n\n# 第二章 扩展\n第二章的正文。\n').book,
      parseBook('b_pdf', '书名：认识神\n文件：https://files.example.org/a.pdf\n').book,
    ],
  };
});

import LibraryView from '../../../components/LibraryView';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

let host: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? '';
const btn = (re: RegExp) => [...document.querySelectorAll('button, a')].find(b => re.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
const click = async (re: RegExp) => {
  const el = btn(re);
  expect(el, `找不到按钮 ${re}`).toBeTruthy();
  await act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
const mount = async () => {
  await act(async () => { root.render(<LibraryView />); });
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
};

beforeEach(() => {
  localStorage.clear();
  flags.samples = false;
  toggleFavoriteMock.mockReset();
  listBooksMock.mockResolvedValue({ ok: true, data: [
    { id: 'b1', title: '《认识神》', author: '巴刻', category: '神学藏书', description: '', type: '电子书', icon: FileText },
  ] });
  setScopedIdentity('userA');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); setScopedIdentity(null); });

describe('图书馆里能读的书', () => {
  it('放了正文的书可以打开读，翻章，下次接着读', async () => {
    await mount();
    await click(/小册子/);
    await click(/^开始阅读$/);
    expect(text()).toContain('第一章的正文。');
    await click(/^下一章/);
    expect(text()).toContain('第二章的正文。');
    expect(text()).not.toContain('第一章的正文。');

    await click(/^关闭$/);
    await click(/小册子/);
    await click(/^继续阅读$/);
    expect(text()).toContain('第二章的正文。');
  });

  it('学院书目里有同名的书，文件接到那一本上，不出现两本', async () => {
    await mount();
    expect(text().match(/认识神/g)).toHaveLength(1);
    await click(/认识神/);
    expect(btn(/^打开 PDF$/)?.getAttribute('href')).toBe('https://files.example.org/a.pdf');
  });

  it('App 自带的书收藏只记在本机，不拿去问服务器', async () => {
    await mount();
    const stars = [...document.querySelectorAll('button[aria-label="收藏"]')];
    expect(stars).toHaveLength(2);
    await act(async () => { stars[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(toggleFavoriteMock).not.toHaveBeenCalled();
    expect(document.querySelectorAll('button[aria-label="取消收藏"]')).toHaveLength(1);
  });
});

describe('正式版不出现示例书', () => {
  it('书目拿不到时，只显示 App 自带的书，并说明书目没加载出来', async () => {
    listBooksMock.mockResolvedValue({ ok: false, reason: 'unavailable', status: 503 });
    await mount();
    expect(text()).not.toContain('基督教要义');
    expect(text()).toContain('小册子');
    const banner = document.querySelector('[data-testid="catalog-status"]')?.textContent ?? '';
    expect(banner).not.toContain('示例');
    expect(banner).toContain('数据服务暂时不可用');
  });

  it('还在加载时不先说「暂无资源」', async () => {
    listBooksMock.mockReturnValue(new Promise(() => {}));
    await mount();
    const search = document.querySelector('input[aria-label="搜索图书馆资源"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '没有这本书');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(text()).toContain('正在加载书目');
    expect(text()).not.toContain('暂无资源');
  });
});
