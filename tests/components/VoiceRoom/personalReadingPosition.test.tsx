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
  await click(byText(book));
  await click(byText(String(chapter)));
};

beforeEach(() => {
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
