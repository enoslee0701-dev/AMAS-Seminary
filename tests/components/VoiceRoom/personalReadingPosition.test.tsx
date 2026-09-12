import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

/**
 * 读经室：**我自己的**阅读位置退出再进来还在不在（OPEN_ISSUES #4）。
 *
 * ## 这验的是什么，不是什么
 *
 * **不是真实语音房验收。** 进真实语音房要麦克风与传输通道，本地起不来；
 * 那一段仍然记在未验证项里，这里一个字都不冒充。
 *
 * 但读经这块不依赖麦克风：翻章只改本地阅读器，落盘只碰本机存储。
 * 所以下面这些跑的是**真的 `VoiceRoomOverlay`**（不是抽出来的替身）：
 * 进房 → 翻到别处 → 退出（unmount）→ 再进来（remount）。
 *
 * ## 两个位置，绝不混为一谈
 *
 * ```
 * 房间共同阅读位置   服务器唯一真相源（room_reading_state），主持人发布
 * 我自己的阅读位置   只存在这台设备的这个浏览器里，按身份 + 房间分桶
 * ```
 *
 * 恢复个人位置**不发布、不修改**房间共同位置 —— 下面有断言钉住
 * `publishReadingPosition` 一次都没被调用过。
 *
 * 网络全部替掉：presence / 共同阅读 / 房间登记 / Gemini 都不出网。
 */

const loadScriptureMock = vi.fn(async (book: string, chapter: number) => [`${book}${chapter}:1 假经文一节`]);
const publishMock = vi.fn(async () => ({ ok: false, code: 'NETWORK' }));
const fetchReadingMock = vi.fn(async () => ({ ok: false, code: 'NETWORK' as const }));
let readingConfigured = false;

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
  formatLocation: (p: { book?: string; chapter?: number } | null) => `${p?.book ?? ''} 第${p?.chapter ?? ''}章`,
  READING_POLL_MS: 1_000_000,
}));

import { VoiceRoomOverlay } from '../../../components/VoiceRoom/VoiceRoomOverlay';

/* ── 自己实现的假 storage：happy-dom 里 spyOn(Storage.prototype) 拦不到，
      会变成空跑假绿（sermonNotesPanel 那轮踩过）。 ───────────────────── */
type WriteMode = 'ok' | 'throw' | 'silent-drop';
class FakeStorage {
  private map = new Map<string, string>();
  mode: WriteMode = 'ok';
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) {
    if (this.mode === 'throw') throw new DOMException('QuotaExceededError');
    if (this.mode === 'silent-drop') return;      // 装作写成功，其实没写
    this.map.set(k, String(v));
  }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
  seed(k: string, v: string) { this.map.set(k, v); }
  raw(k: string) { return this.map.get(k); }
}

const ROOM = 'bible_reading';
const BASE = `amas_reading_position_${ROOM}`;
const keyFor = (id: string) => `${BASE}:user:${id}`;

let fake: FakeStorage;
let realStorage: Storage;
let host: HTMLDivElement;
let root: Root;
/* 这个 overlay 是 createPortal 到 document.body 的，查询只能打在 document 上。
   所以上一条用例的 root 必须真的卸掉，否则它的 DOM 会混进下一条的查询里
   —— 本轮就是这么出过一次假红：单跑绿，整文件跑红。 */
let mounted = false;

const room = {
  id: ROOM, type: 'bible', name: '读经室', desc: '一起读经',
  hostId: 'system', members: 0,
} as never;

const mount = async (userId: string | null, opts: { roomId?: string; strict?: boolean } = {}) => {
  setScopedIdentity(userId);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mounted = true;
  const Wrap = opts.strict ? React.StrictMode : React.Fragment;
  await act(async () => {
    root.render(
      <Wrap>
      <VoiceRoomOverlay
        activeVoiceRoom={opts.roomId ? { ...(room as object), id: opts.roomId } as never : room}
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
      />
      </Wrap>,
    );
  });
  await settle();
};

/**
 * **不卸载**地换房间 / 换身份 —— 同一个组件实例收到新的 props。
 * 这跟 unmount + mount 是两件事：实例内的 ref 全都还在。
 */
const rerender = async (userId: string | null, roomId: string) => {
  setScopedIdentity(userId);
  await act(async () => {
    root.render(
      <VoiceRoomOverlay
        activeVoiceRoom={{ ...(room as object), id: roomId } as never}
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

/** 退出房间。 */
const unmount = async () => {
  if (!mounted) return;
  mounted = false;
  await act(async () => { root.unmount(); });
  host.remove();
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

/** 当前阅读器显示的是哪一章（就是章节选择按钮上的那行字）。 */
const shownChapter = (): string => {
  const b = buttons().find(x => /^[一-龥]+\s+\d+$/.test((x.textContent || '').trim()));
  return b ? (b.textContent || '').trim() : '__NOT_FOUND__';
};

/**
 * 等到阅读器真的显示某一章。
 *
 * 跟随房间位置那条链是异步的（取位置 → onFollow → 取经文 → setState），
 * 固定次数的微任务等待会抓空 —— 本轮就这么出过一次假红：单跑绿、整文件跑红，
 * 而日志显示 loadScripture 其实已经拿到了「约翰福音 3」。按条件等，不按次数猜。
 */
const waitForChapter = async (want: string, tries = 60): Promise<string> => {
  for (let i = 0; i < tries; i++) {
    if (shownChapter() === want) return want;
    await act(async () => { await Promise.resolve(); });
  }
  return shownChapter();
};

/** 顶部那颗「当前章节」按钮，点它打开经卷选择器。 */
const chapterTrigger = () => buttons().find(x => /^[一-龥]+\s+\d+$/.test((x.textContent || '').trim()));

/**
 * 翻到某卷某章：开选择器 →（回到经卷列表 / 必要时切新约）→ 选经卷 → 选章。
 *
 * 两处是产品本来的行为，不是我加的绕路：
 * 经卷列表默认停在旧约；选择器再次打开时**停在上次那一屏**（章节网格），
 * 要先按返回才看得到经卷列表。
 */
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

/* ── 逆序返回的夹具 ──────────────────────────────────────────────────
   把 loadScripture 挂起，按名字**逐个**放行。谁先返回由用例说了算，
   不靠 sleep 去「碰」出一个竞态 —— 那种写法既抓不稳，也掩盖问题。 */
type PendingLoad = { book: string; chapter: number; resolve: (v: string[]) => void };
const pendingLoads: PendingLoad[] = [];
const holdAllLoads = () => {
  loadScriptureMock.mockImplementation((book: string, chapter: number) =>
    new Promise<string[]>(resolve => { pendingLoads.push({ book, chapter, resolve }); }));
};
const releaseLoad = async (book: string, chapter: number) => {
  const i = pendingLoads.findIndex(d => d.book === book && d.chapter === chapter);
  if (i < 0) throw new Error(`没有挂起的取经文请求：${book} ${chapter}`);
  const [d] = pendingLoads.splice(i, 1);
  await act(async () => { d.resolve([`${book}${chapter}:1 假经文一节`]); });
  await settle();
};

beforeEach(() => {
  pendingLoads.length = 0;
  fake = new FakeStorage();
  realStorage = window.localStorage;
  Object.defineProperty(window, 'localStorage', { value: fake, configurable: true, writable: true });
  /* 必须 mockReset 不能只 mockClear：下面有一条用 mockImplementationOnce 造
     「取经文卡在网络上」的场景，mockClear **不清 once 队列**。没消费掉的那个
     会漏给下一条用例 —— 于是跟随链拿到一个永不 resolve 的 promise，
     章节永远不更新。本轮真出过这个假红：单跑绿、整文件跑红。 */
  loadScriptureMock.mockReset();
  loadScriptureMock.mockImplementation(async (book: string, chapter: number) => [`${book}${chapter}:1 假经文一节`]);
  publishMock.mockReset();
  publishMock.mockResolvedValue({ ok: false, code: 'NETWORK' } as never);
  fetchReadingMock.mockReset();
  fetchReadingMock.mockResolvedValue({ ok: false, code: 'NETWORK' } as never);
  readingConfigured = false;
  setScopedIdentity(null);
});
afterEach(() => {
  if (mounted) { mounted = false; act(() => root.unmount()); host.remove(); }
  Object.defineProperty(window, 'localStorage', { value: realStorage, configurable: true, writable: true });
  setScopedIdentity(null);
  document.body.innerHTML = '';
});

describe('OPEN_ISSUES #4 · 退出再进来还在自己的位置', () => {
  it('★ 翻到诗篇 23，退出再进来还是诗篇 23（原缺陷：回到创世记 1）', async () => {
    await mount('userA');
    expect(shownChapter()).toBe('创世记 1');

    await goTo('诗篇', 23);
    expect(shownChapter()).toBe('诗篇 23');

    await unmount();
    await mount('userA');
    expect(await waitForChapter('诗篇 23')).toBe('诗篇 23');
  });

  it('★ 恢复个人位置不碰房间共同位置 —— publish 一次都没调用', async () => {
    await mount('userA');
    await goTo('诗篇', 23);
    await unmount();
    await mount('userA');
    expect(publishMock).not.toHaveBeenCalled();
  });

  it('★ 没翻过就没有位置可恢复，维持原默认，不凭空造一个', async () => {
    await mount('userA');
    expect(shownChapter()).toBe('创世记 1');
    expect(fake.raw(keyFor('userA'))).toBeUndefined();
  });
});

describe('#4 · 换身份', () => {
  it('★ 甲的位置不会显示给乙', async () => {
    await mount('userA');
    await goTo('诗篇', 23);
    await unmount();

    await mount('userB');
    expect(shownChapter()).toBe('创世记 1');
  });

  it('★ 乙翻自己的，各自回各自的位置', async () => {
    await mount('userA');
    await goTo('诗篇', 23);
    await unmount();

    await mount('userB');
    await goTo('罗马书', 8);
    await unmount();

    await mount('userA');
    expect(await waitForChapter('诗篇 23')).toBe('诗篇 23');
    await unmount();

    await mount('userB');
    expect(await waitForChapter('罗马书 8')).toBe('罗马书 8');
  });

  it('★ 没有身份：不写，也不读别人的', async () => {
    await mount(null);
    await goTo('诗篇', 23);
    expect(fake.length).toBe(0);
    await unmount();

    await mount(null);
    expect(shownChapter()).toBe('创世记 1');
  });
});

describe('#4 · 延迟保存期间换了身份', () => {
  it('★ 取经文要等网络；等待期间换了人，这次保存作废，不落进任何人的桶', async () => {
    /* handleSelectScripture 先 await loadScripture 再落盘 —— 这段等待
       足够换一个人登录。发起时把身份记下来，写的时候带着它。 */
    let release: (v: string[]) => void = () => {};
    loadScriptureMock.mockImplementationOnce(() => new Promise<string[]>(r => { release = r; }));

    await mount('userA');
    /* 挑一章**不在** INITIAL_BIBLE_DATA 里的（那里只内置了创世记 1 与诗篇 23）——
       内置章是同步取的，根本不会去网络，也就没有「等待期间」可言。
       第一版就挑了诗篇 23，于是这条用例其实什么都没验到。 */
    await click(chapterTrigger());
    await click(byText('新约'));
    await click(byText('罗马书'));
    await click(byText('8'));           // 卡在 loadScripture 上

    setScopedIdentity('userB');         // 等待期间换人
    await act(async () => { release(['8:1 如今那些在基督耶稣里的就不定罪了']); });
    await settle();

    expect(fake.raw(keyFor('userA'))).toBeUndefined();
    expect(fake.raw(keyFor('userB'))).toBeUndefined();
  });
});

describe('#4 · 存不进去的时候', () => {
  it('★ 写入抛异常：页面不崩，并且有可见提示', async () => {
    await mount('userA');
    fake.mode = 'throw';
    await goTo('诗篇', 23);
    expect(shownChapter()).toBe('诗篇 23');        // 这一次浏览本身不受影响
    expect(text()).toContain('阅读位置没能保存');
  });

  it('★ 静默丢弃（写了读回来是空）：同样算失败，不谎称保存成功', async () => {
    await mount('userA');
    fake.mode = 'silent-drop';
    await goTo('诗篇', 23);
    expect(text()).toContain('阅读位置没能保存');
  });

  it('★ 恢复正常之后提示消失', async () => {
    await mount('userA');
    fake.mode = 'throw';
    await goTo('诗篇', 23);
    expect(text()).toContain('阅读位置没能保存');
    fake.mode = 'ok';
    await goTo('罗马书', 8);
    expect(text()).not.toContain('阅读位置没能保存');
  });
});

describe('#4 · 坏数据与旧数据', () => {
  it('★ 自己桶里存的是坏 JSON：当没有，不崩，也不删原字节', async () => {
    fake.seed(keyFor('userA'), '{不是 JSON');
    await mount('userA');
    expect(shownChapter()).toBe('创世记 1');
    expect(fake.raw(keyFor('userA'))).toBe('{不是 JSON');
  });

  it('★ 形状不对（章不是数字 / 卷是对象 / null）：一律当没有', async () => {
    for (const bad of ['null', '[]', '{"book":"诗篇"}', '{"book":"诗篇","chapter":"23"}',
                       '{"book":{"zh":"诗篇"},"chapter":23}', '{"book":"","chapter":23}',
                       '{"book":"诗篇","chapter":0}', '{"book":"诗篇","chapter":1.5}']) {
      fake.clear();
      fake.seed(keyFor('userA'), bad);
      await mount('userA');
      expect(shownChapter(), `坏数据：${bad}`).toBe('创世记 1');
      await unmount();
    }
  });

  it('★ 不按身份分的旧全局内容：不归给登录者，原字节不丢', async () => {
    fake.seed(BASE, '{"book":"诗篇","chapter":23}');
    await mount('userA');
    expect(shownChapter()).toBe('创世记 1');            // 不认领
    // scopedLocalStore 把归属不明的旧字节挪进隔离位，一个字节不少
    expect(fake.raw(`${BASE}:unclaimed:v1`)).toBe('{"book":"诗篇","chapter":23}');
  });
});

describe('#4 · 与房间共同位置的边界', () => {
  it('★ 跟随中：房间位置赢，个人恢复不把人拽回自己那里', async () => {
    readingConfigured = true;
    fetchReadingMock.mockResolvedValue({
      ok: true,
      state: {
        position: { book: '约翰福音', chapter: 3, verse: null, revision: 7 },
        capabilities: { canPublish: false },
      },
    } as never);

    // 先给 userA 存一个自己的位置
    fake.seed(keyFor('userA'), JSON.stringify({ book: '诗篇', chapter: 23 }));
    await mount('userA');

    expect(await waitForChapter('约翰福音 3')).toBe('约翰福音 3');
    expect(publishMock).not.toHaveBeenCalled();
  });

  it('★ 房间没有共同位置时，个人位置照常恢复', async () => {
    readingConfigured = true;
    fetchReadingMock.mockResolvedValue({
      ok: true,
      state: { position: null, capabilities: { canPublish: false } },
    } as never);

    fake.seed(keyFor('userA'), JSON.stringify({ book: '诗篇', chapter: 23 }));
    await mount('userA');

    expect(await waitForChapter('诗篇 23')).toBe('诗篇 23');
    expect(publishMock).not.toHaveBeenCalled();
  });
});

describe('#4 · 回来晚了的请求不许改写屏幕（监督复现的那条）', () => {
  /**
   * 监督复现：预存罗马书 8 → 进房触发恢复、请求挂住 → 用户自己选了内置的
   * 诗篇 23（同步，立刻显示）→ 那个旧的恢复请求这时才返回 → 画面被拽回罗马书 8。
   *
   * 根因不在「恢复」本身：`handleSelectScripture` 在 await 之后**无条件**
   * setState，谁后返回谁赢。加恢复只是把这条一直都在的路径暴露出来 ——
   * 主持人跟随的新位置、换房间、换身份，同样能被一个回来晚的旧请求盖掉。
   */

  it('★ 旧恢复回来晚了：不许盖掉用户刚翻到的那一章', async () => {
    fake.seed(keyFor('userA'), JSON.stringify({ book: '罗马书', chapter: 8 }));
    holdAllLoads();
    await mount('userA');
    expect(loadScriptureMock).toHaveBeenCalledWith('罗马书', 8);   // 恢复已发出、挂住

    await goTo('诗篇', 23);                 // 内置章，同步就显示出来了
    expect(shownChapter()).toBe('诗篇 23');

    await releaseLoad('罗马书', 8);          // 旧的这时才回来
    expect(shownChapter()).toBe('诗篇 23');  // 屏幕不许自己跳走
  });

  it('★ 两个取经文请求逆序返回：后发的赢，先发的丢掉', async () => {
    holdAllLoads();
    await mount('userA');

    await goTo('罗马书', 8);        // 先发，挂住
    await goTo('以赛亚书', 40);      // 后发，挂住

    await releaseLoad('以赛亚书', 40);
    expect(shownChapter()).toBe('以赛亚书 40');

    await releaseLoad('罗马书', 8);              // 先发的这时才回来
    expect(shownChapter()).toBe('以赛亚书 40');   // 不许被拽回去
  });

  it('★ 逆序返回时，存下来的也得是用户最后选的那一章', async () => {
    holdAllLoads();
    await mount('userA');
    await goTo('罗马书', 8);
    await goTo('以赛亚书', 40);
    await releaseLoad('以赛亚书', 40);
    await releaseLoad('罗马书', 8);
    expect(fake.raw(keyFor('userA'))).toBe(JSON.stringify({ book: '以赛亚书', chapter: 40 }));
  });

  it('★ 等待期间换了身份：屏幕也不许被那份旧结果改写（不只是别写错桶）', async () => {
    holdAllLoads();
    await mount('userA');
    await goTo('罗马书', 8);
    setScopedIdentity('userB');
    await releaseLoad('罗马书', 8);

    expect(shownChapter()).toBe('创世记 1');
    expect(fake.raw(keyFor('userA'))).toBeUndefined();
    expect(fake.raw(keyFor('userB'))).toBeUndefined();
  });

  it('★ 房间共同位置到了之后，旧恢复不许把人从共同位置拽走', async () => {
    readingConfigured = true;
    fetchReadingMock.mockResolvedValue({
      ok: true, state: { position: null, capabilities: { canPublish: false } },
    } as never);
    fake.seed(keyFor('userA'), JSON.stringify({ book: '罗马书', chapter: 8 }));
    holdAllLoads();

    await mount('userA');
    expect(loadScriptureMock).toHaveBeenCalledWith('罗马书', 8);   // 房间没位置 → 恢复发出、挂住

    /* 主持人发布了位置。回到前台会立刻重取 —— 这是 useSharedReading 本来就有的
       路径（visibilitychange），比等轮询稳，也不用假定时器。 */
    fetchReadingMock.mockResolvedValue({
      ok: true,
      state: {
        position: { book: '诗篇', chapter: 23, verse: null, revision: 9 },
        capabilities: { canPublish: false },
      },
    } as never);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(await waitForChapter('诗篇 23')).toBe('诗篇 23');

    await releaseLoad('罗马书', 8);           // 旧恢复这时才回来
    expect(shownChapter()).toBe('诗篇 23');   // 跟随的位置不许被它盖掉
    expect(publishMock).not.toHaveBeenCalled();
  });

  it('★ 旧请求还挂着的时候选了内置章：正文要出来，不许卡在转圈上', async () => {
    holdAllLoads();
    await mount('userA');
    await goTo('罗马书', 8);
    expect(text()).toContain('正在获取经文');

    await goTo('诗篇', 23);                       // 内置章，不走网络
    expect(text()).not.toContain('正在获取经文');
    expect(shownChapter()).toBe('诗篇 23');
  });
});

describe('#4 · 卸载之后就没有写入权了（监督二次复审）', () => {
  /**
   * 监督复现：手动选罗马书 8 → 请求挂住 → 退出房间（unmount）→ 同一个账号
   * 重新进来 → 选诗篇 23 并已正确落盘 → 旧实例那个请求这时才返回，
   * 把存储改回罗马书 8。**屏幕当时还是诗篇 23，下次进来才发现回到了错的位置。**
   *
   * 上一版的三重判据（请求代次 / 房间 / 身份）拦不住：那三个都是**实例内**的 ref，
   * 旧实例里统统没变；而 localStorage 是全局的。少的是一条实例级活性判据 ——
   * 卸载即撤销写入权。
   */

  it('★ 退出后旧请求返回：不许改写新实例刚存好的位置', async () => {
    holdAllLoads();
    await mount('userA');
    await goTo('罗马书', 8);          // 挂住
    await unmount();                  // 退出房间

    await mount('userA');             // 同一个账号重新进来
    await goTo('诗篇', 23);
    const stored = fake.raw(keyFor('userA'));
    expect(stored).toContain('诗篇');

    await releaseLoad('罗马书', 8);    // 旧实例的请求这时才回来
    expect(fake.raw(keyFor('userA'))).toBe(stored);
    expect(shownChapter()).toBe('诗篇 23');
  });

  it('☐ 退出后旧请求返回：屏幕也不许被它改写（护栏，修前也是绿的）', async () => {
    /* 旧实例的 setState 打在已卸载的树上，本来就看不见 —— 这条修前也绿。
       留着是护栏：真正出问题的是**落盘**那条（上面那个 ★）。 */
    holdAllLoads();
    await mount('userA');
    await goTo('罗马书', 8);
    await unmount();

    await mount('userA');
    await releaseLoad('罗马书', 8);
    expect(shownChapter()).toBe('创世记 1');
  });

  it('☐ 退出后旧请求失败：也不许弹提示（护栏，修前也是绿的）', async () => {
    loadScriptureMock.mockReset();
    let reject: (e: Error) => void = () => {};
    loadScriptureMock.mockImplementationOnce(() => new Promise<string[]>((_, rj) => { reject = rj; }));
    loadScriptureMock.mockImplementation(async (b: string, c: number) => [`${b}${c}:1 假经文一节`]);

    await mount('userA');
    await goTo('罗马书', 8);
    await unmount();

    await mount('userA');
    await act(async () => { reject(new Error('网络断了')); });
    await settle();
    expect(text()).not.toContain('获取失败');
    expect(shownChapter()).toBe('创世记 1');
  });
});

describe('#4 · 同一个实例里换房间 / 换身份', () => {
  it('★ 不卸载地换到另一间房：恢复的是那一间房自己的位置', async () => {
    /* 同一个实例收到新的 roomId。实例内的 ref 全都还在 ——
       「已恢复过」如果是个裸 boolean，新房间的位置就永远不会恢复。 */
    fake.seed('amas_reading_position_bible_reading:user:userA', JSON.stringify({ book: '诗篇', chapter: 23 }));
    fake.seed('amas_reading_position_room_b:user:userA', JSON.stringify({ book: '罗马书', chapter: 8 }));

    await mount('userA');
    expect(await waitForChapter('诗篇 23')).toBe('诗篇 23');

    await rerender('userA', 'room_b');
    expect(await waitForChapter('罗马书 8')).toBe('罗马书 8');
  });

  it('★ 不卸载地换身份：恢复的是新身份自己的位置', async () => {
    fake.seed(keyFor('userA'), JSON.stringify({ book: '诗篇', chapter: 23 }));
    fake.seed(keyFor('userB'), JSON.stringify({ book: '罗马书', chapter: 8 }));

    await mount('userA');
    expect(await waitForChapter('诗篇 23')).toBe('诗篇 23');

    await rerender('userB', ROOM);
    expect(await waitForChapter('罗马书 8')).toBe('罗马书 8');
  });

  it('☐ StrictMode 下重复挂载：位置照样恢复（护栏，修前也是绿的）', async () => {
    /* StrictMode 会 mount → unmount → mount。这一条**修前修后都绿** ——
       记在这里是为了钉住：活性标记必须在 effect 里置 true，只靠初值的话
       重新挂载后就永远停在 false，位置再也恢复不了。不是先红后绿的复现用例。 */
    fake.seed(keyFor('userA'), JSON.stringify({ book: '诗篇', chapter: 23 }));
    await mount('userA', { strict: true });
    expect(await waitForChapter('诗篇 23')).toBe('诗篇 23');
    expect(loadScriptureMock.mock.calls.filter(c => c[0] === '诗篇').length).toBe(0);  // 内置章，不走网络
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   按节定位（a5149e7 的返修）。三条都在**真的 VoiceRoomOverlay** 上跑。
   ──────────────────────────────────────────────────────────────────────── */

/** 经文行（现在是 button）。返回当前渲染出来的那几行。 */
/* 经文行 = 有 aria-pressed **且**以节号开头。位置条上的「同步我的位置」
   也带 aria-pressed，只按 aria-pressed 取会把它算成一行经文（第一版就这么
   把节号整体错开了一位）。 */
const verseRows = () => buttons().filter(b =>
  b.getAttribute('aria-pressed') !== null && /^\d/.test((b.textContent || '').trim()));
const pickedVerseRow = () => verseRows().find(b => b.getAttribute('aria-pressed') === 'true');

describe('按节定位 · 选中的那一节要真的活得下来', () => {
  it('★ 重开房间恢复到第几节（存了 verse 就得选回来）', async () => {
    /* 走真实路径：进房 → 翻到诗篇 23 → 选第 2 节 → 退出 → 再进来。 */
    await mount('userA');
    await goTo('诗篇', 23);
    await click(verseRows()[1]);
    expect(JSON.parse(fake.raw(keyFor('userA')) || '{}')).toMatchObject({ chapter: 23, verse: 2 });

    await unmount();
    await mount('userA');
    expect(await waitForChapter('诗篇 23')).toBe('诗篇 23');

    const picked = pickedVerseRow();
    expect(picked, '存过第 2 节，回来却没有任何一行是选中的').toBeTruthy();
    expect((picked!.textContent || '').trim().startsWith('2')).toBe(true);
  });

  it('★ 换章之后：上一章选中的节不能带到新章', async () => {
    await mount('userA');
    await goTo('诗篇', 23);
    await click(verseRows()[1]);                       // 选中第 2 节
    expect(pickedVerseRow()).toBeTruthy();

    /* 跟随房间跳到另一章（silent 分支）——这条路原来不清选中的节。 */
    await goTo('罗马书', 8);
    expect(await waitForChapter('罗马书 8')).toBe('罗马书 8');
    expect(pickedVerseRow(), '换了章还留着上一章的节，主持人一发布就是错的').toBeUndefined();
  });

  it('★ 换房间 / 换身份之后，选中的节要清掉', async () => {
    await mount('userA');
    await goTo('诗篇', 23);
    await click(verseRows()[0]);
    expect(pickedVerseRow()).toBeTruthy();

    await rerender('userB', 'preaching_room');         // 同一实例换房换人
    await settle();
    expect(pickedVerseRow(), '乙进来看到甲选的那一节').toBeUndefined();
  });

  it('★ 选节只落盘，不发布给房间', async () => {
    await mount('userA');
    await goTo('诗篇', 23);
    publishMock.mockClear();
    await click(verseRows()[2]);
    expect(publishMock, '选节绝不发布').not.toHaveBeenCalled();
    expect(JSON.parse(fake.raw(keyFor('userA')) || '{}')).toMatchObject({ chapter: 23, verse: 3 });
  });

  it('★ 读屏读得到经文本身：可访问名称里要有正文，不能只剩「第 N 节」', async () => {
    await mount('userA');
    await goTo('诗篇', 23);
    const row = verseRows()[0];
    const label = row.getAttribute('aria-label');
    const body = (row.textContent || '').replace(/^\d+\s*/, '').trim();
    expect(body.length, '正文得有内容').toBeGreaterThan(0);
    /* 有 aria-label 就会**顶掉**正文：要么别设，要么把正文包进去。 */
    if (label) expect(label).toContain(body.slice(0, 6));
  });
});

describe('按节定位 · 恢复是异步的，晚到的那一份不能乱套', () => {
  /**
   * 恢复要先去取经文（非内置章会走网络）。这段时间里可能：换人、换房、
   * 用户自己又翻到别处、或者干脆取失败。**晚回来的那次恢复一律不算数** ——
   * 尤其不能把上一个账号存的节套到新账号 / 新房间 / 别的章上。
   *
   * ⚠ 用例设计上有个坑（第一版就掉进去了）：要是泄漏的节号在当前这一章里
   * **不存在**，屏幕上根本没有那一行，断言就会「因为看不见而通过」。
   * 所以这里一律用小节号（第 2 节），当前章里一定有这一行。
   */
  const deferredScripture = () => {
    let release: (v: string[]) => void = () => {};
    let fail: (e: unknown) => void = () => {};
    loadScriptureMock.mockImplementation(() => new Promise<string[]>((res, rej) => {
      release = res; fail = rej;
    }));
    return { release: (v: string[]) => release(v), fail: (e: unknown) => fail(e) };
  };
  const CHAPTER = ['1 起初有道', '2 这道太初与神同在', '3 万物是借着他造的'];

  it('★ 恢复还没回来就换了身份（同一间房）：晚到的那一份不选节、也不换章', async () => {
    fake.seed(keyFor('userA'), JSON.stringify({ book: '约翰福音', chapter: 1, verse: 2 }));
    const gate = deferredScripture();

    await mount('userA');                       // 恢复发起，卡在取经文
    await rerender('userB', ROOM);              // 同一实例、同一间房，换成乙
    await settle();
    const before = shownChapter();

    gate.release(CHAPTER);                      // 甲的那次现在才回来
    await settle();

    expect(pickedVerseRow(), '晚到的恢复把甲存的节套到乙头上了').toBeUndefined();
    expect(shownChapter(), '也不该把章换成甲存的那一章').toBe(before);
  });

  it('★ 恢复时取经文失败：不套 saved.verse', async () => {
    fake.seed(keyFor('userA'), JSON.stringify({ book: '约翰福音', chapter: 1, verse: 2 }));
    const gate = deferredScripture();

    await mount('userA');
    expect(shownChapter()).toBe('创世记 1');     // 还停在默认章（有第 2 行）
    gate.fail(new Error('network down'));
    await settle();

    expect(pickedVerseRow(), '章都没加载成功，节不该被选中').toBeUndefined();
  });

  it('★ 恢复在飞时用户自己翻到别处：以用户那次为准，晚到的恢复不抢', async () => {
    fake.seed(keyFor('userA'), JSON.stringify({ book: '约翰福音', chapter: 1, verse: 2 }));
    const gate = deferredScripture();

    await mount('userA');
    await goTo('诗篇', 23);                      // 内置章，立刻生效（有第 2 行）
    expect(shownChapter()).toBe('诗篇 23');

    gate.release(CHAPTER);
    await settle();

    expect(shownChapter(), '晚到的恢复把用户翻的那一章顶掉了').toBe('诗篇 23');
    expect(pickedVerseRow(), '更不该在这一章上选中第 2 节').toBeUndefined();
  });

  it('★ 一切正常时照常恢复到那一节（别把守卫写成永不恢复）', async () => {
    fake.seed(keyFor('userA'), JSON.stringify({ book: '约翰福音', chapter: 1, verse: 2 }));
    const gate = deferredScripture();

    await mount('userA');
    gate.release(CHAPTER);
    await settle();

    expect(await waitForChapter('约翰福音 1')).toBe('约翰福音 1');
    const picked = pickedVerseRow();
    expect(picked, '正常路径必须恢复得到那一节').toBeTruthy();
    expect((picked!.textContent || '').trim().startsWith('2')).toBe(true);
  });
});
