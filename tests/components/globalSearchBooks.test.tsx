import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import GlobalSearch from '../../components/GlobalSearch';
import { writeLibraryCache } from '../../services/libraryCatalogCache';
import { takeRequestedBook } from '../../services/libraryContent';
import { ViewState } from '../../types';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { localStorage.clear(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('搜索也搜得到书', () => {
  it('按书名或作者找到，点了去图书馆并直接定位到那本', async () => {
    writeLibraryCache([{ id: 'b1', title: '认识神', author: '巴刻', type: '电子书' }]);
    const go = vi.fn();
    await act(async () => {
      root.render(<GlobalSearch courses={[]} newsItems={[]} onClose={() => {}} onViewChange={go} {...({} as any)} />);
    });
    const input = document.querySelector('input') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '巴刻');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const row = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('认识神'));
    expect(row).toBeTruthy();
    await act(async () => { row!.click(); });
    expect(go).toHaveBeenCalledWith(ViewState.LIBRARY);
    expect(takeRequestedBook()).toBe('认识神');
    expect(takeRequestedBook()).toBe('');
  });
});
