import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

/**
 * 按节定位的**最后一段用户链**：主持人发布到第几节之后，跟随者那边到底发生了什么。
 *
 * ## 缺口（本文件先复现）
 *
 * 后端、`roomReadingService`、`useSharedReading` 三层早就带着 verse 走，
 * 位置条上也确实写着「约翰福音 3:16」。但**阅读器这一端把 verse 丢了**：
 *
 * ```tsx
 * React.useCallback((p: { book: string; chapter: number }) => {
 *   void applyScriptureRef.current?.(p.book, p.chapter, true);   // ← p.verse 没人接
 * }, [])
 * ```
 *
 * 于是跟随者看到的是「房间正在读约翰福音 3:16」这一行字，屏幕停在第 3 章开头，
 * 那一节既没有高亮、也没有滚到眼前 —— 用户还得自己在整章里找。
 * 个人恢复那条同理：节选回来了（aria-pressed），但**屏幕不动**，
 * 存的是第 16 节，回来看到的还是第 1 节。
 *
 * 还有一处发不出去的：位置条的 `atRoomPosition` 只比书 + 章，
 * 房间已在约翰福音 3 时，主持人选了第 16 节，按钮仍然写「房间已在此处」且禁用 ——
 * **同章换节根本发不出去**，按节定位到这里断掉。
 *
 * ## 这里不验什么
 *
 * 不是真机、不是真实多人。网络全部替身，房间位置由 `fetchReadingMock` 给定；
 * 「两个真人在两台手机上」仍然是未验证项，这个文件一个字都不冒充。
 *
 * 不可破坏的三条（下面都有断言钉着）：
 *   选个人节仍然不发布 · 跟随不覆盖我自己的进度 · 晚到的请求不串场
 */

const loadScriptureMock = vi.fn();
const publishMock = vi.fn();
const fetchReadingMock = vi.fn();
let readingConfigured = true;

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
  isReadingBackendConfigured: () => readingConfigured,
  fetchReadingPosition: (...a: unknown[]) => fetchReadingMock(...(a as [])),
  publishReadingPosition: (...a: unknown[]) => publishMock(...(a as [])),
  /* 用真实那份的写法：有节就带节。位置条上的徽标就是它渲染出来的。 */
  formatLocation: (p: { book?: string; chapter?: number; verse?: number | null } | null) =>
    p ? (p.verse ? `${p.book} ${p.chapter}:${p.verse}` : `${p.book} ${p.chapter}`) : '',
  READING_POLL_MS: 1_000_000,
}));

import { VoiceRoomOverlay } from '../../../components/VoiceRoom/VoiceRoomOverlay';

/* ── 存储替身（happy-dom 里 spyOn(Storage.prototype) 拦不到） ───────────── */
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

/** 约翰福音 3：造到 20 节，第 16 节要在**屏幕上真的存在**，否则断言会因看不见而假绿。 */
const JOHN3 = Array.from({ length: 20 }, (_, i) => `${i + 1} 约翰福音三章第${i + 1}节`);

let fake: FakeStorage;
let realStorage: Storage;
let host: HTMLDivElement;
let root: Root;
let mounted = false;
/** 每一次 scrollIntoView 落在哪个元素上（happy-dom 的实现是空跑，只记调用）。 */
let scrolled: Element[] = [];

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

const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};

const text = () => document.body.textContent ?? '';
const buttons = () => [...document.querySelectorAll('button')];
const byText = (t: string) => buttons().find(b => (b.textContent || '').trim() === t);
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const byPart = (part: string) => buttons().find(b => (b.textContent || '').includes(part));

/* 经文行 = 有 aria-pressed **且**以节号开头。位置条上的「同步我的位置」
   也带 aria-pressed，只按 aria-pressed 取会把它算成一行经文（第一版就这么
   把节号整体错开了一位）。 */
const verseRows = () => buttons().filter(b =>
  b.getAttribute('aria-pressed') !== null && /^\d/.test((b.textContent || '').trim()));
const pickedVerseRow = () => verseRows().find(b => b.getAttribute('aria-pressed') === 'true');
const rowNumber = (el: Element | undefined) =>
  el ? Number((el.textContent || '').trim().match(/^\d+/)?.[0] ?? NaN) : null;
/** 屏幕被带到了第几节（最后一次 scrollIntoView 落在哪一行）。 */
const scrolledVerse = () => {
  const row = [...scrolled].reverse().find(e => e.getAttribute?.('aria-pressed') !== null);
  return rowNumber(row);
};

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

/** 房间当前位置（主持人已经发布好的那一份）。 */
const roomAt = (p: { book: string; chapter: number; verse: number | null; revision?: number }, canPublish = false) => {
  fetchReadingMock.mockResolvedValue({
    ok: true,
    state: {
      position: { book: p.book, chapter: p.chapter, verse: p.verse, revision: p.revision ?? 7 },
      capabilities: { canPublish },
    },
  } as never);
};

beforeEach(() => {
  /* React 19 的 act 在这个环境里要显式开关，否则每次 act 都刷一行警告，
     证据日志被它淹掉（courseBootScheduling 那轮同样处理）。 */
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  readingConfigured = true;
  fake = new FakeStorage();
  realStorage = window.localStorage;
  Object.defineProperty(window, 'localStorage', { value: fake, configurable: true, writable: true });
  loadScriptureMock.mockReset();
  loadScriptureMock.mockImplementation(async (book: string, chapter: number) =>
    (book === '约翰福音' && chapter === 3) ? JOHN3 : [`${book}${chapter}:1 假经文一节`]);
  publishMock.mockReset();
  publishMock.mockResolvedValue({ ok: false, code: 'NETWORK' } as never);
  fetchReadingMock.mockReset();
  fetchReadingMock.mockResolvedValue({ ok: false, code: 'NETWORK' } as never);
  scrolled = [];
  vi.spyOn(window.Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
    scrolled.push(this);
  });
  setScopedIdentity(null);
});
afterEach(() => {
  if (mounted) { mounted = false; act(() => root.unmount()); host.remove(); }
  vi.restoreAllMocks();
  Object.defineProperty(window, 'localStorage', { value: realStorage, configurable: true, writable: true });
  setScopedIdentity(null);
  document.body.innerHTML = '';
});

describe('按节定位 · 主持人发布到第几节，跟随者要真的到那一节', () => {
  it('★ 房间在读 约翰福音 3:16：跟随者那一行要高亮（不能只有徽标写着位置）', async () => {
    roomAt({ book: '约翰福音', chapter: 3, verse: 16 });
    await mount('userB');

    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');
    expect(text(), '位置条本来就写得出来').toContain('约翰福音 3:16');

    const picked = pickedVerseRow();
    expect(picked, '整章都到了，第 16 节却没有任何标记：用户得自己在章里找').toBeTruthy();
    expect(rowNumber(picked)).toBe(16);
  });

  it('★ 屏幕要带到那一节，不是把人留在章首', async () => {
    roomAt({ book: '约翰福音', chapter: 3, verse: 16 });
    await mount('userB');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');
    await settle();

    expect(scrolledVerse(), '没有任何一行被滚到眼前').toBe(16);
  });

  it('★ 跟随定位**不写进我自己的位置** —— 房间进度不是我的进度', async () => {
    fake.seed(keyFor('userB'), JSON.stringify({ book: '诗篇', chapter: 23, verse: 2 }));
    roomAt({ book: '约翰福音', chapter: 3, verse: 16 });
    await mount('userB');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');

    expect(JSON.parse(fake.raw(keyFor('userB')) || '{}'), '房间位置盖掉了我自己存的那一节')
      .toMatchObject({ book: '诗篇', chapter: 23, verse: 2 });
    expect(publishMock, '跟随绝不回写服务器').not.toHaveBeenCalled();
  });

  it('★ 房间发的是整章（verse=null）：不该凭空挑一节出来', async () => {
    roomAt({ book: '约翰福音', chapter: 3, verse: null });
    await mount('userB');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');

    expect(pickedVerseRow(), '房间没指定节，界面却自己选了一节').toBeUndefined();
  });

  it('★ 暂停跟随后点「回到房间进度」：同样要回到那一节', async () => {
    roomAt({ book: '约翰福音', chapter: 3, verse: 16 });
    await mount('userB');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');

    await click(byPart('暂停跟随'));
    await goTo('诗篇', 23);                       // 自己翻走
    expect(pickedVerseRow()).toBeUndefined();

    scrolled = [];
    await click(byPart('回到房间进度'));
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');
    await settle();

    expect(rowNumber(pickedVerseRow()), '回到房间进度只回到章，没回到节').toBe(16);
    expect(scrolledVerse(), '也该把屏幕带过去').toBe(16);
  });

  it('★ 主持人换到另一节：跟随者跟着换（新 revision 才算新位置）', async () => {
    roomAt({ book: '约翰福音', chapter: 3, verse: 16, revision: 7 });
    await mount('userB');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');
    expect(rowNumber(pickedVerseRow())).toBe(16);

    /* 主持人改发第 3 节 —— 换一个 revision。回到前台会立刻重新取一次。 */
    roomAt({ book: '约翰福音', chapter: 3, verse: 3, revision: 8 });
    scrolled = [];
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();

    expect(rowNumber(pickedVerseRow()), '房间换了节，跟随者还停在上一节').toBe(3);
    expect(scrolledVerse()).toBe(3);
  });

  it('☐ 同一个位置反复轮询：不许把用户一次次拽回去（护栏）', async () => {
    roomAt({ book: '约翰福音', chapter: 3, verse: 16, revision: 7 });
    await mount('userB');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');

    await click(verseRows()[2]);                       // 我自己看第 3 节
    expect(rowNumber(pickedVerseRow())).toBe(3);

    const before = fetchReadingMock.mock.calls.length;
    scrolled = [];
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();

    expect(fetchReadingMock.mock.calls.length, '这一下要真的重新取了一次位置')
      .toBeGreaterThan(before);
    expect(rowNumber(pickedVerseRow()), '位置没变，却被拽回第 16 节').toBe(3);
    expect(scrolledVerse(), '位置没变就不该再滚一次').toBeNull();
  });

  it('★ 晚到的跟随不串场：用户已经自己翻到别处，房间那一节不许套上来', async () => {
    let release: (v: string[]) => void = () => {};
    loadScriptureMock.mockImplementation((book: string, chapter: number) => {
      if (book === '约翰福音' && chapter === 3) return new Promise<string[]>(res => { release = res; });
      return Promise.resolve([`${book}${chapter}:1 假经文一节`]);
    });
    roomAt({ book: '约翰福音', chapter: 3, verse: 2 });   // 第 2 节：诗篇 23 里也有这一行
    await mount('userB');

    await goTo('诗篇', 23);                               // 内置章，同步生效
    expect(shownChapter()).toBe('诗篇 23');

    await act(async () => { release(JOHN3); });           // 跟随那次现在才回来
    await settle();

    expect(shownChapter(), '晚到的跟随把用户翻的那一章顶掉了').toBe('诗篇 23');
    expect(pickedVerseRow(), '更不该在这一章上选中第 2 节').toBeUndefined();
  });
});

describe('按节定位 · 个人恢复要让屏幕停在那一节', () => {
  it('★ 存的是 约翰福音 3:16：重新进来屏幕就在第 16 节', async () => {
    fake.seed(keyFor('userA'), JSON.stringify({ book: '约翰福音', chapter: 3, verse: 16 }));
    await mount('userA');

    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');
    await settle();

    expect(rowNumber(pickedVerseRow()), '节要选回来（这条修前就是绿的）').toBe(16);
    expect(scrolledVerse(), '选是选上了，屏幕还停在章首：用户得自己滚下去找').toBe(16);
  });

  it('★ 我自己点一节：屏幕不跳（我点的地方本来就在眼前）', async () => {
    await mount('userA');
    await goTo('诗篇', 23);
    scrolled = [];
    await click(verseRows()[2]);

    expect(pickedVerseRow()).toBeTruthy();
    expect(scrolledVerse(), '用户自己点的那一下不该让页面跳动').toBeNull();
  });
});

describe('按节定位 · 主持人要发得出「同一章换一节」', () => {
  it('★ 房间已在约翰福音 3（整章），我选第 16 节：按钮要能发，且带上节', async () => {
    roomAt({ book: '约翰福音', chapter: 3, verse: null }, true);
    publishMock.mockResolvedValue({
      ok: true,
      state: {
        position: { book: '约翰福音', chapter: 3, verse: 16, revision: 8 },
        capabilities: { canPublish: true },
      },
    } as never);
    await mount('host1');
    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');

    await click(verseRows()[15]);                 // 第 16 节
    expect(rowNumber(pickedVerseRow())).toBe(16);

    const btn = byPart('带领大家读') ?? byPart('房间已在此处');
    expect(btn, '找不到发布按钮').toBeTruthy();
    expect((btn as HTMLButtonElement).disabled, '同章换节被「房间已在此处」挡住了，发不出去').toBe(false);

    await click(btn);
    expect(publishMock).toHaveBeenCalledWith(ROOM, '约翰福音', 3, expect.objectContaining({ verse: 16 }));
  });
});
