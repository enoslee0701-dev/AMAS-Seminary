import { describe, it, expect, afterEach } from 'vitest';
import { copyText } from '../../services/clipboard';

/**
 * 复制这一层只负责一件事：真去写，然后如实回报成败。
 *
 * 三条路都要走一遍 —— 其中两条正是界面原来会说谎的地方：
 * 写入被拒、以及这台设备根本没有剪贴板 API。
 */

const realClipboard = (navigator as unknown as { clipboard: unknown }).clipboard;
const setClipboard = (impl: unknown) => {
  Object.defineProperty(navigator, 'clipboard', { value: impl, configurable: true, writable: true });
};
afterEach(() => setClipboard(realClipboard));

describe('copyText', () => {
  it('☐ 写成了回 true，并且真把那串字交出去了', async () => {
    const seen: string[] = [];
    setClipboard({ writeText: async (v: string) => { seen.push(v); } });
    expect(await copyText('账号 848539078838')).toBe(true);
    expect(seen).toEqual(['账号 848539078838']);
  });

  it('★ 被拒时回 false，不抛（界面据此不许说「已复制」）', async () => {
    setClipboard({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
    expect(await copyText('x')).toBe(false);
  });

  it('★ 这台设备没有剪贴板 API：回 false，不抛', async () => {
    setClipboard(undefined);
    expect(await copyText('x')).toBe(false);
    setClipboard({});                      // 有 clipboard 但没有 writeText
    expect(await copyText('x')).toBe(false);
  });
});
