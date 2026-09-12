import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

/**
 * 读经室：**主动开启共享之后，跟随者才跟得上主持人正在看的地方**。
 *
 * ## 原需求与现状
 *
 * `DEVELOPMENT_ROADMAP.md` P1-2 的「不做什么」里写着：不做共享滚动位置、
 * 不引入 WebSocket 栈。于是今天的契约是「主持人每换一个地方，就点一次
 * 『带领大家读这里』」——**翻页不广播**。
 *
 * 缺口在这里：主持人讲道时一路往下读，跟随者停在他上一次点击的那一章，
 * 除非他记得每换一处就再点一次。「跟随」这颗按钮承诺的是「跟着房间走」，
 * 实际跟的是「主持人上次想起来点的那一下」。
 *
 * ## 这一包做的边界
 *
 * 只加**主持人显式打开**的一个开关：开着的时候，他自己翻到哪一章 / 选中哪一节，
 * 就把那个位置发布为房间位置。关着就完全是原来的行为。
 *
 *   复用的通道   仍然是 PUT /api/rooms/:id/reading-position + 3s 轮询
 *   复用的角色   仍然是服务端 requireRoomManager 判定的 canPublish
 *   没有新增     没有新权限、没有新表、没有实时通道、没有像素级滚动
 *   节流         最快 3 秒一次并只发最新位置（后端 30 次/分钟的命令限流）
 *
 * 像素级共享滚动与多人光标**仍然没做**，那需要实时通道（见报告里的方案与阻塞）。
 *
 * ## 不验什么
 *
 * 不是真机、不是真实多人：网络全部替身。两个真实账号在同一间房里的行为
 * 仍然是 NOT_RUN，这个文件一个字都不冒充。
 */

const loadScriptureMock = vi.fn();
const publishMock = vi.fn();
const fetchReadingMock = vi.fn();

vi.mock('../../../services/scriptureService', () => ({
  loadScripture: (b: string, c: number) => loadScriptureMock(b, c),
}));
vi.mock('../../../services/geminiService', () => ({
  generateTheologicalResponse: () => Promise.resolve(''),
}));
vi.mock('../../../services/roomService', () => ({
  registerRoom: () => Promise.resolve({ ok: false }),
  isBackendConfigured: () => false,
}));
vi.mock('../../../services/roomPresenceService', () => ({
  isRoomBackendConfigured: () => false,
  joinRoom: () => Promise.resolve({ ok: false }),
  leaveRoom: () => Promise.resolve({ ok: false }),
  fetchPresence: () => Promise.resolve({ ok: false }),
  sendHeartbeat: () => Promise.resolve({ ok: false }),
  clearPresence: () => {},
  HEARTBEAT_MS: 1_000_000,
  PRESENCE_POLL_MS: 1_000_000,
}));
vi.mock('../../../services/roomReadingService', () => ({
  isReadingBackendConfigured: () => true,
  fetchReadingPosition: (...a: unknown[]) => fetchReadingMock(...(a as [])),
  publishReadingPosition: (...a: unknown[]) => publishMock(...(a as [])),
  formatLocation: (p: { book?: string; chapter?: number; verse?: number | null } | null) =>
    p ? (p.verse ? `${p.book} ${p.chapter}:${p.verse}` : `${p.book} ${p.chapter}`) : '',
  READING_POLL_MS: 1_000_000,
}));

import { VoiceRoomOverlay } from '../../../components/VoiceRoom/VoiceRoomOverlay';

class FakeStorage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
  seed(k: string, v: string) { this.map.set(k, v); }
  raw(k: string) { return this.map.get(k); }
}

const ROOM = 'bible_reading';
const keyFor = (id: string) => `amas_reading_position_${ROOM}:user:${id}`;
const JOHN3 = Array.from({ length: 20 }, (_, i) => `${i + 1} 约翰福音三章第${i + 1}节`);

let fake: FakeStorage;
let realStorage: Storage;
let host: HTMLDivElement;
let root: Root;
let mounted = false;
let revision = 7;

const room = {
  id: ROOM, type: 'bible', name: '读经室', desc: '一起读经',
  hostId: 'system', members: 0,
} as never;

const mount = async (userId: string | null) => {
  setScopedIdentity(userId);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mounted = true;
  await act(async () => {
    root.render(
      <VoiceRoomOverlay
        activeVoiceRoom={room}
        isRoomMinimized={false}
        setIsRoomMinimized={() => {}}
        setActiveVoiceRoom={() => {}}
        isMicOn={false}
        setIsMicOn={() => {}}
        showToast={() => {}}
        contacts={[]}
        conversations={[]}
        initialChats={[]}
        onUpdateRoom={() => {}}
        onShareToFeed={() => {}}
        onEndRoom={() => {}}
        currentUserId={userId ?? undefined}
      />,
    );
  });
  await settle();
};
const unmount = async () => {
  if (!mounted) return;
  mounted = false;
  await act(async () => { root.unmount(); });
  host.remove();
};

const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
/** 推进时间（自动同步有 3 秒节流），顺带把微任务放干净。 */
const tick = async (ms: number) => {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  await settle();
};

const text = () => document.body.textContent ?? '';
const buttons = () => [...document.querySelectorAll('button')];
const byText = (t: string) => buttons().find(b => (b.textContent || '').trim() === t);
const byPart = (part: string) => buttons().find(b => (b.textContent || '').includes(part));
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
/* 经文行 = 有 aria-pressed **且**以节号开头。位置条上的「同步我的位置」
   也带 aria-pressed，只按 aria-pressed 取会把它算成一行经文（第一版就这么
   把节号整体错开了一位）。 */
const verseRows = () => buttons().filter(b =>
  b.getAttribute('aria-pressed') !== null && /^\d/.test((b.textContent || '').trim()));
const shownChapter = (): string => {
  const b = buttons().find(x => /^[一-龥]+\s+\d+$/.test((x.textContent || '').trim()));
  return b ? (b.textContent || '').trim() : '__NOT_FOUND__';
};
const waitForChapter = async (want: string, tries = 60): Promise<string> => {
  for (let i = 0; i < tries; i++) {
    if (shownChapter() === want) return want;
    await act(async () => { await Promise.resolve(); });
  }
  return shownChapter();
};
const chapterTrigger = () => buttons().find(x => /^[一-龥]+\s+\d+$/.test((x.textContent || '').trim()));
const goTo = async (book: string, chapter: number) => {
  await click(chapterTrigger());
  if (text().includes('选择章节')) {
    await click(document.querySelector('button[class*="-ml-1"]') ?? undefined);
  }
  if (!byText(book)) await click(byText('新约'));
  if (!byText(book)) await click(byText('旧约'));
  await click(byText(book));
  await click(byText(String(chapter)));
};

/** 「同步我的位置」那颗开关（主持人才有）。 */
const shareToggle = () => byPart('同步我的位置');
/** 发布出去的位置，按调用顺序。 */
const published = () => publishMock.mock.calls.map(c => {
  const [, book, chapter, opts] = c as [string, string, number, { verse?: number | null }];
  return opts?.verse ? `${book} ${chapter}:${opts.verse}` : `${book} ${chapter}`;
});

const roomState = (position: { book: string; chapter: number; verse: number | null } | null, canPublish: boolean) => ({
  ok: true,
  state: {
    position: position ? { ...position, revision } : null,
    capabilities: { canPublish },
  },
});

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  revision = 7;
  fake = new FakeStorage();
  realStorage = window.localStorage;
  Object.defineProperty(window, 'localStorage', { value: fake, configurable: true, writable: true });
  loadScriptureMock.mockReset();
  loadScriptureMock.mockImplementation(async (book: string, chapter: number) =>
    (book === '约翰福音' && chapter === 3) ? JOHN3 : [`${book}${chapter}:1 假经文一节`]);
  fetchReadingMock.mockReset();
  fetchReadingMock.mockResolvedValue(roomState(null, true) as never);
  publishMock.mockReset();
  /* 发布成功：房间位置变成刚发的那个，revision 递增（服务端行为）。 */
  publishMock.mockImplementation(async (_r: string, book: string, chapter: number, opts: { verse?: number | null }) => {
    revision += 1;
    return roomState({ book, chapter, verse: opts?.verse ?? null }, true);
  });
  setScopedIdentity(null);
});
afterEach(() => {
  if (mounted) { mounted = false; act(() => root.unmount()); host.remove(); }
  vi.useRealTimers();
  Object.defineProperty(window, 'localStorage', { value: realStorage, configurable: true, writable: true });
  setScopedIdentity(null);
  document.body.innerHTML = '';
});

describe('主动开启共享：跟随者跟得到主持人正在看的地方', () => {
  it('★ 开关只给能发布的人看（普通成员没有这颗按钮）', async () => {
    fetchReadingMock.mockResolvedValue(roomState(null, false) as never);
    await mount('member1');
    expect(shareToggle(), '普通成员不该看到「同步我的位置」').toBeUndefined();
  });

  it('★ 主持人打开开关：当前位置立刻成为房间位置', async () => {
    await mount('host1');
    await goTo('诗篇', 23);
    publishMock.mockClear();

    await click(shareToggle());
    await tick(0);

    expect(published(), '打开共享却什么都没发出去').toEqual(['诗篇 23']);
  });

  it('★ 开着的时候自己翻到别处：房间位置跟着走（不必再点一次）', async () => {
    await mount('host1');
    await goTo('诗篇', 23);
    await click(shareToggle());
    await tick(0);
    publishMock.mockClear();

    await goTo('约翰福音', 3);
    await waitForChapter('约翰福音 3');
    await tick(3_000);

    expect(published(), '开着共享翻了章，房间还停在上一处').toEqual(['约翰福音 3']);
  });

  it('★ 开着的时候选中某一节：房间位置带上那一节', async () => {
    await mount('host1');
    await goTo('约翰福音', 3);
    await waitForChapter('约翰福音 3');
    await click(shareToggle());
    await tick(0);
    publishMock.mockClear();

    await click(verseRows()[15]);            // 第 16 节
    await tick(3_000);

    expect(published()).toEqual(['约翰福音 3:16']);
  });

  it('★ 没开开关：翻页照旧不广播（原契约不变）', async () => {
    await mount('host1');
    await goTo('诗篇', 23);
    await goTo('约翰福音', 3);
    await waitForChapter('约翰福音 3');
    await tick(5_000);

    expect(publishMock, '没开共享就发布了位置').not.toHaveBeenCalled();
  });

  it('★ 关掉之后不再跟着我走', async () => {
    await mount('host1');
    await goTo('诗篇', 23);
    await click(shareToggle());
    await tick(0);
    await click(shareToggle());               // 再点一次 = 关
    publishMock.mockClear();

    await goTo('约翰福音', 3);
    await waitForChapter('约翰福音 3');
    await tick(5_000);

    expect(publishMock, '关掉之后还在发').not.toHaveBeenCalled();
  });

  it('★ 连着翻三章：不是三次请求，而且最后停在最后那一章', async () => {
    /* 后端命令限流 30 次/分钟。逐次翻页都发一遍会把主持人自己打成 429。 */
    await mount('host1');
    await goTo('诗篇', 23);
    await click(shareToggle());
    await tick(0);
    publishMock.mockClear();

    await goTo('创世记', 1);
    await goTo('罗马书', 8);
    await goTo('约翰福音', 3);
    await waitForChapter('约翰福音 3');
    await tick(5_000);

    expect(publishMock.mock.calls.length, '每翻一页发一次，会把自己打成限流')
      .toBeLessThanOrEqual(2);
    expect(published().at(-1), '最后房间该停在我最后翻到的那一章').toBe('约翰福音 3');
  });
});

describe('自动同步失败要停下来并说实话', () => {
  it('★ 另一位主持人抢先（409）：停掉自动同步并说明，不谎称已同步', async () => {
    await mount('host1');
    await goTo('诗篇', 23);
    publishMock.mockImplementation(async () => ({ ok: false, code: 'CONFLICT', state: roomState({ book: '罗马书', chapter: 8, verse: null }, true).state }));

    await click(shareToggle());
    await tick(0);

    expect(text()).toContain('另一位主持人');
    expect(text(), '失败了还说在同步').not.toContain('正在同步我的位置');
    publishMock.mockClear();
    await goTo('约翰福音', 3);
    await waitForChapter('约翰福音 3');
    await tick(5_000);
    expect(publishMock, '已经停了却还在发').not.toHaveBeenCalled();
  });

  it('★ 被限流（429）：说「太频繁」并停下来，不把它说成没同步成功以外的事', async () => {
    await mount('host1');
    await goTo('诗篇', 23);
    publishMock.mockImplementation(async () => ({ ok: false, code: 'RATE_LIMITED' }));

    await click(shareToggle());
    await tick(0);

    expect(text()).toContain('太频繁');
  });

  it('★ 网络不确定：不断言服务端没收到，只说没能确认', async () => {
    await mount('host1');
    await goTo('诗篇', 23);
    publishMock.mockImplementation(async () => ({ ok: false, code: 'NETWORK' }));

    await click(shareToggle());
    await tick(0);

    expect(text()).toContain('没能确认');
    expect(text(), '超时不能断言服务端没处理').not.toContain('服务器没有收到');
  });

  it('★ 退出房间后，挂起的那一次不许再发（卸载 = 撤销写入权）', async () => {
    await mount('host1');
    await goTo('诗篇', 23);
    await click(shareToggle());
    await tick(0);
    publishMock.mockClear();

    await goTo('约翰福音', 3);       // 落在节流窗口里，等着发
    await waitForChapter('约翰福音 3');
    await unmount();
    await tick(10_000);

    expect(publishMock, '人都离开房间了还在替他发布位置').not.toHaveBeenCalled();
  });
});

describe('跟随者这一侧的边界（护栏）', () => {
  it('☐ 暂停跟随之后，房间位置再变也不拉动我', async () => {
    fetchReadingMock.mockResolvedValue(roomState({ book: '约翰福音', chapter: 3, verse: 16 }, false) as never);
    await mount('member1');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');

    await click(byPart('暂停跟随'));
    await goTo('诗篇', 23);
    expect(shownChapter()).toBe('诗篇 23');

    revision += 1;                   // 主持人又发布了一处
    fetchReadingMock.mockResolvedValue(roomState({ book: '罗马书', chapter: 8, verse: null }, false) as never);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();

    expect(shownChapter(), '暂停跟随了还被拽走').toBe('诗篇 23');
  });

  it('☐ 跟着房间走不会改写我自己的阅读进度', async () => {
    fake.seed(keyFor('member1'), JSON.stringify({ book: '诗篇', chapter: 23, verse: 2 }));
    fetchReadingMock.mockResolvedValue(roomState({ book: '约翰福音', chapter: 3, verse: 16 }, false) as never);
    await mount('member1');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');

    expect(JSON.parse(fake.raw(keyFor('member1')) || '{}'))
      .toMatchObject({ book: '诗篇', chapter: 23, verse: 2 });
  });
});
