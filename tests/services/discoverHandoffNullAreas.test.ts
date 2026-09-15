import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity, writeScoped } from '../../services/scopedLocalStore';
import {
  readDiscoverHandoffState, hasPendingDiscoverHandoff, claimDiscoverHandoff,
  readClaimedDiscoverHandoffs, dismissDiscoverHandoff, SUPPORTED_ASSESSMENT,
} from '../../services/christianProfile/discoverHandoff';

/**
 * 交接记录里的空区域 —— T-014 复现。
 *
 * ## 问题
 *
 * `parseHandoff` / `parseList` 只检查 `areas` 是不是非空数组，**不看里面每一项**。
 * 本机字节里只要有一个 `null`（旧版本、写一半被打断、别的标签页、手改）：
 *
 * ```
 * {"assessment":"quick-faith-v1","areas":[null,{"key":"bible","value":72,...}],...}
 * ```
 *
 * `discoverHandoffId` 做 `a.key` 就抛 TypeError。而 `App.tsx` 在初始 state 里
 * 调 `hasPendingDiscoverHandoff()` —— **整个 App 冷启动白屏**，每次都白，
 * 因为那个全局键不会自己消失。
 *
 * ## 合同
 *
 * 坏的那一项当作没有；一项都不剩就当整份不存在。不猜、不补、**不删原字节**。
 * 本机 fixture：只用 localStorage，不连后端、不碰真实测评数据。
 */

const STORE_KEY = 'amas_discover_handoff_v1';
const CLAIMED_KEY = 'amas_discover_handoff_claimed_v1';

const bible = { key: 'bible', value: 72, level: '较稳定' };
const handoff = (areas: unknown[]) => ({
  source: 'app-discover', assessment: SUPPORTED_ASSESSMENT, entry: 'unlock',
  areas, capturedAt: '2026-09-15T00:00:00.000Z',
});

beforeEach(() => { localStorage.clear(); setScopedIdentity(null); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); });

describe('未认领的那份里有空区域', () => {
  it('★ 不抛 —— App 冷启动那一步（hasPendingDiscoverHandoff）不能白屏', () => {
    localStorage.setItem(STORE_KEY, JSON.stringify(handoff([null, bible])));
    expect(() => hasPendingDiscoverHandoff()).not.toThrow();
    expect(hasPendingDiscoverHandoff()).toBe(true);
  });

  it('★ 空项丢掉，好的那项照常显示', () => {
    localStorage.setItem(STORE_KEY, JSON.stringify(handoff([null, bible, 'x', 7, { key: 'bible' }])));
    const st = readDiscoverHandoffState();
    expect(st).not.toBeNull();
    expect(st!.handoff.areas).toEqual([bible]);
  });

  it('★ 一项都不剩 → 当作没有，且原字节不动', () => {
    const raw = JSON.stringify(handoff([null, undefined, {}]));
    localStorage.setItem(STORE_KEY, raw);
    expect(() => readDiscoverHandoffState()).not.toThrow();
    expect(readDiscoverHandoffState()).toBeNull();
    expect(hasPendingDiscoverHandoff()).toBe(false);
    expect(localStorage.getItem(STORE_KEY)).toBe(raw);
  });

  it('☐ 登录后认领 / 关掉也不抛', () => {
    localStorage.setItem(STORE_KEY, JSON.stringify(handoff([null, bible])));
    setScopedIdentity('userA');
    expect(() => claimDiscoverHandoff()).not.toThrow();
    expect(readClaimedDiscoverHandoffs().map(h => h.areas)).toEqual([[bible]]);
    expect(() => dismissDiscoverHandoff()).not.toThrow();
  });
});

describe('已认领清单里有空区域', () => {
  it('★ 不抛，空项丢掉；整份都坏的那条不算', () => {
    setScopedIdentity('userA');
    writeScoped(CLAIMED_KEY, JSON.stringify([
      handoff([null]),
      { ...handoff([bible, null]), claimedAt: '2026-09-15T01:00:00.000Z' },
    ]));
    expect(() => readDiscoverHandoffState()).not.toThrow();
    const claimed = readClaimedDiscoverHandoffs();
    expect(claimed).toHaveLength(1);
    expect(claimed[0].areas).toEqual([bible]);
    expect(readDiscoverHandoffState()!.claimed).toBe(true);
  });
});
