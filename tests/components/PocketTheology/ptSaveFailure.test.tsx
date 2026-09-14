import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 口袋神学：**这台设备存不下时，一个字都不说**。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「主要模块 · 口袋神学（独立子模块）」；
 *        它把 XP、连续天数、徽章、灵修札记都记在这台设备上
 *        （services/scopedLocalStore 的 amas_pt_state:user:<id>）
 * 入口   「我的」→ 快捷入口「口袋神学」，或课程页的口袋神学入口
 * ```
 *
 * ## 实现现状
 *
 * ```ts
 * export const saveState = (s: PTUserState): boolean => {      // ← 会回报成败
 *   try { return writeScoped(STORAGE_KEY, JSON.stringify(s)); } catch { return false; }
 * };
 *
 * useEffect(() => {
 *   saveState(state);          // ← 返回值被丢掉
 *   schedulePtStatePush(state);
 * }, [state]);
 * ```
 *
 * `writeScoped` 在**配额满 / 浏览器不让存 / 没有可用身份**时都会返回 false。
 * 那三种情况下学员的 XP、连续天数与札记一概留不下来，而界面照常显示，
 * 重开之后回到上一次存下的那份 —— 跟课程进度那处（第七十二包）同一类，
 * 只是这里连「说一句」都没有。
 *
 * 合成 storage 拒写，不连后端、不碰真实账号。
 */

vi.mock('../../../services/ptSyncService', () => ({
  isPtSyncAvailable: () => false,
  fetchServerPtState: async () => null,
  mergePtState: (local: unknown) => local,
  schedulePtStatePush: () => {},
  ptSyncIdentity: () => 'userA',
}));

import PocketTheologyView from '../../../components/PocketTheology/PocketTheologyView';
import { setScopedIdentity } from '../../../services/scopedLocalStore';
import { STORAGE_KEY } from '../../../components/PocketTheology/helpers';

/** 自己实现的假 storage：happy-dom 里 spyOn(Storage.prototype) 拦不到。 */
class FakeStorage {
  private map = new Map<string, string>();
  refuse = false;
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { if (this.refuse) throw new DOMException('QuotaExceededError'); this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

let fake: FakeStorage;
let realStorage: Storage;
let host: HTMLDivElement;
let root: Root;

const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const text = () => host.textContent ?? '';
const notice = () => host.querySelector('[data-testid="pt-save-status"]');
const btn = (re: RegExp) => [...host.querySelectorAll('button')]
  .find(b => re.test((b.textContent || '').trim())) || null;

/** 已经上过手的学员（跳过 onboarding）。 */
const seedOnboarded = () => {
  fake.setItem(`${STORAGE_KEY}:user:userA`, JSON.stringify({
    xp: 30, streak: { current: 2, longest: 2, lastDate: '2026-09-13' },
    /* progress 的值是一条完成记录（含 completedAt），不是布尔 —— 见 PTUserState。 */
    progress: { l1_1: { completedAt: '2026-09-13T02:00:00.000Z', xp: 10 } },
    badges: [], journal: [], dailyGoalMinutes: 3, favorites: [],
    onboarded: true,
  }));
};

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<PocketTheologyView onBack={() => {}} />); });
  await settle();
};

beforeEach(() => {
  fake = new FakeStorage();
  realStorage = window.localStorage;
  Object.defineProperty(window, 'localStorage', { value: fake, configurable: true, writable: true });
  setScopedIdentity('userA');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  document.body.innerHTML = '';
  Object.defineProperty(window, 'localStorage', { value: realStorage, configurable: true, writable: true });
  setScopedIdentity(null);
  vi.restoreAllMocks();
});

describe('口袋神学：存不下就要说', () => {
  it('★ 这台设备存不下时要说出来，不许闷头继续', async () => {
    seedOnboarded();
    fake.refuse = true;                         // 配额满 / 浏览器不让存
    await mount();

    expect(notice(), '存不下却一个字都不说').not.toBeNull();
    expect(text()).toMatch(/没能存|存不下/);
    expect(text(), '要说清后果').toMatch(/重开|回到上一次/);
  });

  it('★ 没有可用身份时同样存不下，也要说', async () => {
    seedOnboarded();
    setScopedIdentity(null);                    // writeScoped 没有身份就不写
    await mount();

    expect(notice(), '没有身份时写不进去，界面却不说').not.toBeNull();
  });

  it('★ 腾出空间后「再试一次」：真的存进去了才改口', async () => {
    seedOnboarded();
    fake.refuse = true;
    await mount();
    expect(notice()).not.toBeNull();

    fake.refuse = false;                        // 用户清了空间
    const retry = btn(/再试一次/);
    expect(retry, '没有补救入口').not.toBeNull();
    await act(async () => { retry!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();

    expect(notice(), '已经存下了还挂着那条提示').toBeNull();
    expect(fake.getItem(`${STORAGE_KEY}:user:userA`), '按钮点了却没真写进去').toBeTruthy();
  });

  it('☐ 存得下就什么都不显示（护栏：别没事吓唬人）', async () => {
    seedOnboarded();
    await mount();
    expect(notice()).toBeNull();
  });
});
