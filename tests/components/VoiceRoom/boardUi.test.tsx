import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 歌词同步、轮流读经、音乐模式（V-09）。设计文档 §5.2、§5.3、§6.5。
 *
 *   歌词：主持放上去（空行分段），翻到哪一段全房显示哪一段；听众没有翻页按钮；没放时听众什么都看不到。
 *   轮流读经：经节按台上的人轮转分段；轮到我才有「读完了」；主持可替人点；读完显示「这一章读完了」。
 *   音乐模式：只在允许的房间、台上、transport 支持时出现。
 */

import SlidesPanel from '../../../components/VoiceRoom/board/SlidesPanel';
import ReadingRotation from '../../../components/VoiceRoom/board/ReadingRotation';
import StageControls from '../../../components/VoiceRoom/stage/StageControls';
import type { RoomBoard } from '../../../components/VoiceRoom/board/useRoomBoard';
import type { RoomStage } from '../../../components/VoiceRoom/stage/useRoomStage';
import type { RoomVoice } from '../../../components/VoiceRoom/useRoomVoice';
import { rotationSegments, splitSections, type Board, type BoardCommand } from '../../../services/boardService';
import type { StageView } from '../../../services/stageService';

const ME = 'me';
const sent: BoardCommand[] = [];
const fakeBoard = (board: Board | null): RoomBoard => ({
  status: 'ready', state: { roomId: 'r', revision: 3, board }, busy: false, refresh: vi.fn(async () => {}),
  send: vi.fn(async (cmd: BoardCommand) => { sent.push(cmd); return { ok: true as const, state: { roomId: 'r', revision: 4, board } }; }),
});
const lyrics = (current = 0): Board => ({ kind: 'slides', variant: 'lyrics', title: '奇异恩典', items: ['第一段词', '第二段词', '第三段词'], seconds: [], current });
const rotation = (current = 0): Board => ({ kind: 'rotation', book: '约翰福音', chapter: 3, verseCount: 12, perPerson: 5, readers: ['a', ME, 'c'], current });
const seats = (ids: (string | null)[]) => ids.map((userId, index) => ({ index, userId, locked: false, muted: true }));
const stageOf = (isManager: boolean, seatIds: (string | null)[] = [null, 'a', ME]): RoomStage => ({
  status: 'ready', busy: false, skewMs: 0, refresh: vi.fn(async () => {}), send: vi.fn(),
  view: {
    stage: { roomId: 'r', revision: 1, config: { micMode: 'free', seatCount: 4, speakSeconds: null }, seats: seats(seatIds), queue: [], invites: [], timer: null, serverNow: 0 },
    me: { userId: ME, isManager, seat: seatIds.indexOf(ME) >= 0 ? seatIds.indexOf(ME) : null, muted: true, queuePosition: null, invite: null, canPublish: true, removed: false },
  } as StageView,
});
const people = new Map([['a', { name: '李姊妹', avatar: null }], ['c', { name: '陈弟兄', avatar: null }]]);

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
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label);
const click = async (label: string) => {
  const b = btn(label);
  if (!b) throw new Error(`找不到按钮：${label}；页面：${text()}`);
  await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const typeInto = async (el: HTMLTextAreaElement | HTMLInputElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = ''; sent.length = 0;
});

describe('分段', () => {
  it('歌词按空行分段，段内换行保留', () => {
    expect(splitSections('一行\n二行\n\n\n三行\r\n\r\n  ')).toEqual(['一行\n二行', '三行']);
  });
  it('轮流读经分段与后端一致：12 节、每人 5 节、3 人 → 1–5 / 6–10 / 11–12', () => {
    expect(rotationSegments({ verseCount: 12, perPerson: 5, readers: ['a', 'b', 'c'] }).map(s => [s.userId, s.from, s.to]))
      .toEqual([['a', 1, 5], ['b', 6, 10], ['c', 11, 12]]);
  });
});

describe('歌词同步', () => {
  it('★ 听众：看到当前段和下一段，没有翻页按钮', async () => {
    await render(<SlidesPanel board={fakeBoard(lyrics(1))} variant="lyrics" isManager={false} showToast={() => {}} />);
    expect(text()).toContain('歌词 · 奇异恩典');
    expect(text()).toContain('第 2 / 3 段');
    expect(text()).toContain('第二段词');
    expect(text()).toContain('下一段：第三段词');
    expect(btn('下一段')).toBeFalsy();
  });

  it('主持：下一段 / 上一段 / 收起', async () => {
    await render(<SlidesPanel board={fakeBoard(lyrics(1))} variant="lyrics" isManager showToast={() => {}} />);
    await click('下一段');
    await click('上一段');
    await click('收起');
    expect(sent).toEqual([{ type: 'next' }, { type: 'prev' }, { type: 'clear' }]);
  });

  it('没放歌词：听众什么都看不到；主持看到「放歌词」，填好后按空行分段放上去，并提示版权', async () => {
    await render(<SlidesPanel board={fakeBoard(null)} variant="lyrics" isManager={false} showToast={() => {}} />);
    expect(text()).toBe('');
    act(() => root!.unmount()); root = null;
    await render(<SlidesPanel board={fakeBoard(null)} variant="lyrics" isManager showToast={() => {}}
      presets={[{ title: '奇异恩典', text: '奇异恩典 何等甘甜\n\n前我失丧 今被寻回' }]} />);
    await click('放歌词');
    expect(text()).toContain('请只使用有授权或公版的歌词');
    await click('奇异恩典');
    await click('放上去（2 段）');
    expect(sent).toEqual([{ type: 'set', board: { kind: 'slides', variant: 'lyrics', title: '奇异恩典', items: ['奇异恩典 何等甘甜', '前我失丧 今被寻回'] } }]);
  });

  it('自己填：太长时不能放，并说明上限', async () => {
    await render(<SlidesPanel board={fakeBoard(null)} variant="lyrics" isManager showToast={() => {}} />);
    await click('放歌词');
    await typeInto(document.getElementById('slides-text') as HTMLTextAreaElement, '词'.repeat(700));
    expect(text()).toContain('内容太长');
    expect((btn('放上去（1 段）') as HTMLButtonElement).disabled).toBe(true);
  });

  it('看板上是轮流读经时，歌词区不显示', async () => {
    await render(<SlidesPanel board={fakeBoard(rotation())} variant="lyrics" isManager showToast={() => {}} />);
    expect(text()).toBe('');
  });
});

describe('轮流读经', () => {
  const chapter = { book: '约翰福音', chapter: 3, verseCount: 12 };

  it('主持开始：读的人取自台上（按麦位顺序），选每人几节', async () => {
    await render(<ReadingRotation board={fakeBoard(null)} stage={stageOf(true, [ME, 'a', null, 'c'])} people={people} meId={ME}
      showToast={() => {}} chapter={chapter} onGoTo={() => {}} />);
    await click('轮流读经');
    expect(text()).toContain('约翰福音 第 3 章 · 共 12 节');
    expect(text()).toContain('我 → 李姊妹 → 陈弟兄');
    await click('3 节');
    await click('开始');
    expect(sent).toEqual([{ type: 'set', board: { kind: 'rotation', book: '约翰福音', chapter: 3, verseCount: 12, perPerson: 3, readers: [ME, 'a', 'c'] } }]);
  });

  it('台上没人：不能开始，并说明', async () => {
    await render(<ReadingRotation board={fakeBoard(null)} stage={stageOf(true, [null, null])} people={people} meId={ME}
      showToast={() => {}} chapter={chapter} onGoTo={() => {}} />);
    await click('轮流读经');
    expect(text()).toContain('台上还没有人');
    expect((btn('开始') as HTMLButtonElement).disabled).toBe(true);
  });

  it('别人在读：显示谁在读哪几节、下一位；我没有「读完了」', async () => {
    await render(<ReadingRotation board={fakeBoard(rotation(0))} stage={stageOf(false)} people={people} meId={ME}
      showToast={() => {}} chapter={chapter} onGoTo={() => {}} />);
    expect(text()).toContain('李姊妹正在读第 1–5 节');
    expect(text()).toContain('下一位：我（第 6–10 节）');
    expect(btn('读完了')).toBeFalsy();
  });

  it('★ 轮到我：「轮到你读第 6–10 节」+「读完了」', async () => {
    await render(<ReadingRotation board={fakeBoard(rotation(1))} stage={stageOf(false)} people={people} meId={ME}
      showToast={() => {}} chapter={chapter} onGoTo={() => {}} />);
    expect(text()).toContain('轮到你读第 6–10 节');
    await click('读完了');
    expect(sent).toEqual([{ type: 'done' }]);
  });

  it('主持可以替人点；读完了显示「这一章读完了」；屏幕不在那一章时可以「去第 3 章」', async () => {
    const go = vi.fn();
    await render(<ReadingRotation board={fakeBoard(rotation(0))} stage={stageOf(true)} people={people} meId={ME}
      showToast={() => {}} chapter={{ book: '创世记', chapter: 1, verseCount: 31 }} onGoTo={go} />);
    await click('替 TA 点读完了');
    await click('去第 3 章');
    expect(sent).toEqual([{ type: 'done' }]);
    expect(go).toHaveBeenCalledWith('约翰福音', 3);
    act(() => root!.unmount()); root = null;
    await render(<ReadingRotation board={fakeBoard(rotation(3))} stage={stageOf(true)} people={people} meId={ME}
      showToast={() => {}} chapter={chapter} onGoTo={go} />);
    expect(text()).toContain('这一章读完了');
    expect(btn('收起')).toBeTruthy();
  });
});

describe('音乐模式', () => {
  const voice = (o: Partial<RoomVoice> = {}) => ({
    state: 'connected', available: true, peers: [], micOn: false, error: null, errorCode: null,
    joinVoice: vi.fn(), leaveVoice: vi.fn(), toggleMic: vi.fn(), setMic: vi.fn(), clearError: vi.fn(),
    musicMode: false, setMusicMode: vi.fn(async () => {}), ...o,
  }) as unknown as RoomVoice;

  it('敬拜室台上：有「音乐模式」，打开时提示戴耳机', async () => {
    const toast = vi.fn();
    const v = voice();
    await render(<StageControls stage={stageOf(false)} voice={v} showToast={toast} onOpenManage={() => {}} allowMusicMode />);
    await click('音乐模式');
    expect(v.setMusicMode).toHaveBeenCalledWith(true);
    expect(toast).toHaveBeenCalledWith('音乐模式已打开：请戴耳机，以免伴奏回到麦克风里');
  });

  it('不是敬拜室、不在台上、transport 不支持：都没有这个按钮', async () => {
    await render(<StageControls stage={stageOf(false)} voice={voice()} showToast={() => {}} onOpenManage={() => {}} />);
    expect(btn('音乐模式')).toBeFalsy();
    act(() => root!.unmount()); root = null;
    await render(<StageControls stage={stageOf(false, [null, 'a'])} voice={voice()} showToast={() => {}} onOpenManage={() => {}} allowMusicMode />);
    expect(btn('音乐模式')).toBeFalsy();
    act(() => root!.unmount()); root = null;
    await render(<StageControls stage={stageOf(false)} voice={voice({ setMusicMode: undefined })} showToast={() => {}} onOpenManage={() => {}} allowMusicMode />);
    expect(btn('音乐模式')).toBeFalsy();
  });
});
