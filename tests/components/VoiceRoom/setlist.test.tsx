import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 敬拜室本场歌单（V-16）。设计文档 §5.2 P1。
 *
 *   听众：没有歌单时什么都不显示；有歌单时看到正在唱 / 下一首 / 全部，不能点。
 *   主持：排歌单（一行一首，可从「推荐诗歌」加）；点哪首标哪首正在唱；上下移动；下一首；
 *        「推荐诗歌」里有这首的歌词时，一键放歌词（同一套同步翻段）；改歌单；清空。
 */

import SetlistPanel, { parseSetlistText } from '../../../components/VoiceRoom/board/SetlistPanel';
import type { RoomBoard } from '../../../components/VoiceRoom/board/useRoomBoard';
import type { BoardCommand, Setlist } from '../../../services/boardService';

const sent: BoardCommand[] = [];
const fakeBoard = (setlist: Setlist | null): RoomBoard => ({
  status: 'ready', state: { roomId: 'r', revision: 1, board: null, ...(setlist ? { setlist } : {}) }, busy: false, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: BoardCommand) => { sent.push(cmd); return { ok: true as const, state: { roomId: 'r', revision: 2, board: null } }; }),
});
const SONGS = ['奇异恩典', '恩典之路', '祢是我的力量'];
const presets = [{ title: '恩典之路', text: '第一段\n第一段第二行\n\n第二段' }, { title: '真平安' , text: '一段' }];

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.body.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const typeInto = async (el: HTMLTextAreaElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = ''; sent.length = 0;
});

describe('歌单文本', () => {
  it('一行一首，去空白、去空行，最多 30 首、每首 40 字', () => {
    expect(parseSetlistText('  奇异恩典 \n\n恩典之路\r\n')).toEqual(['奇异恩典', '恩典之路']);
    expect(parseSetlistText(Array.from({ length: 35 }, (_, i) => `歌${i}`).join('\n')).length).toBe(30);
    expect(parseSetlistText('字'.repeat(50))[0]!.length).toBe(40);
  });
});

describe('听众', () => {
  it('没有歌单：什么都不显示', async () => {
    await render(<SetlistPanel board={fakeBoard(null)} isManager={false} showToast={() => {}} />);
    expect(text()).toBe('');
  });
  it('★ 有歌单：看到正在唱、下一首、全部（正在唱那首标出来）；不能点', async () => {
    await render(<SetlistPanel board={fakeBoard({ songs: SONGS, current: 1 })} isManager={false} showToast={() => {}} />);
    expect(text()).toContain('正在唱：恩典之路');
    expect(text()).toContain('下一首：祢是我的力量');
    expect(text()).toContain('第 2 / 3 首');
    expect(document.querySelector('[aria-current="true"]')!.textContent).toContain('恩典之路（正在唱）');
    expect(document.querySelectorAll('button').length).toBe(0);
  });
});

describe('主持', () => {
  it('★ 排歌单：一行一首，可以从「推荐诗歌」加', async () => {
    await render(<SetlistPanel board={fakeBoard(null)} isManager showToast={() => {}} presets={presets} />);
    await click(btn('排歌单'));
    await typeInto(document.getElementById('setlist-text') as HTMLTextAreaElement, '奇异恩典\n');
    await click(btn('+ 恩典之路'));
    expect((document.getElementById('setlist-text') as HTMLTextAreaElement).value).toBe('奇异恩典\n恩典之路');
    await click(btn('保存歌单（2 首）'));
    expect(sent).toEqual([{ type: 'setlist_set', songs: ['奇异恩典', '恩典之路'] }]);
  });

  it('还没开始：「开始第一首」；点哪首标哪首；点正在唱的不发请求', async () => {
    await render(<SetlistPanel board={fakeBoard({ songs: SONGS, current: -1 })} isManager showToast={() => {}} />);
    expect(text()).toContain('还没开始');
    await click(btn('开始第一首'));
    await click([...document.querySelectorAll('li button')].find(b => b.textContent!.includes('祢是我的力量')));
    expect(sent).toEqual([{ type: 'setlist_goto', index: 0 }, { type: 'setlist_goto', index: 2 }]);
  });

  it('★ 上下移动 = 按新顺序重存；第一首不能再往前、最后一首不能再往后', async () => {
    await render(<SetlistPanel board={fakeBoard({ songs: SONGS, current: 0 })} isManager showToast={() => {}} />);
    expect(btn('把「奇异恩典」往前移')!.disabled).toBe(true);
    expect(btn('把「祢是我的力量」往后移')!.disabled).toBe(true);
    await click(btn('把「祢是我的力量」往前移'));
    expect(sent).toEqual([{ type: 'setlist_set', songs: ['奇异恩典', '祢是我的力量', '恩典之路'] }]);
  });

  it('★ 正在唱的这首在「推荐诗歌」里有歌词：一键放歌词（空行分段）；没有就不出现这个按钮', async () => {
    await render(<SetlistPanel board={fakeBoard({ songs: SONGS, current: 1 })} isManager showToast={() => {}} presets={presets} />);
    await click(btn('放这首的歌词'));
    expect(sent).toEqual([{ type: 'set', board: { kind: 'slides', variant: 'lyrics', title: '恩典之路', items: ['第一段\n第一段第二行', '第二段'] } }]);
    act(() => root!.unmount()); root = null;
    await render(<SetlistPanel board={fakeBoard({ songs: SONGS, current: 0 })} isManager showToast={() => {}} presets={presets} />);
    expect(btn('放这首的歌词')).toBeFalsy();
  });

  it('最后一首没有「下一首」；改歌单带出原来的歌单；清空', async () => {
    await render(<SetlistPanel board={fakeBoard({ songs: SONGS, current: 2 })} isManager showToast={() => {}} />);
    expect(btn('下一首')).toBeFalsy();
    await click(btn('改歌单'));
    expect((document.getElementById('setlist-text') as HTMLTextAreaElement).value).toBe(SONGS.join('\n'));
    await click(btn('清空'));
    expect(sent).toEqual([{ type: 'setlist_clear' }]);
  });

  it('失败时提示服务器的话', async () => {
    const toast = vi.fn();
    const b = fakeBoard({ songs: SONGS, current: 0 });
    b.send = vi.fn(async () => ({ ok: false as const, code: 'FORBIDDEN' as const, message: '这一步需要主持来操作' }));
    await render(<SetlistPanel board={b} isManager showToast={toast} />);
    await click(btn('下一首'));
    expect(toast).toHaveBeenCalledWith('这一步需要主持来操作');
  });
});
