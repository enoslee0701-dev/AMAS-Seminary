import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/** 在口袋神学首页往下翻过之后点开「词典」，原来停在词典的中间。 */
vi.mock('../../../services/ptSyncService', () => ({
  isPtSyncAvailable: () => false,
  fetchServerPtState: async () => null,
  mergePtState: (local: unknown) => local,
  schedulePtStatePush: () => {},
  ptSyncIdentity: () => 'userA',
}));

import PocketTheologyView from '../../../components/PocketTheology/PocketTheologyView';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root; let main: HTMLElement;
afterEach(() => { act(() => root.unmount()); main.remove(); });

const press = (re: RegExp) => {
  const b = [...document.querySelectorAll('button, [role="button"]')].find(e => re.test((e.textContent || '').trim()));
  if (b) act(() => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  return !!b;
};

describe('口袋神学', () => {
  it('打开子页面从顶部开始', async () => {
    main = document.createElement('main');
    document.body.appendChild(main);
    root = createRoot(main);
    await act(async () => { root.render(<PocketTheologyView onBack={() => {}} />); });
    press(/先到处看看/);
    main.scrollTop = 600;
    expect(press(/^(神学)?词典/)).toBe(true);
    expect(main.scrollTop).toBe(0);
  });
});
