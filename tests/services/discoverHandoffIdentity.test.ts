import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import {
  captureDiscoverHandoff, readDiscoverHandoff, readDiscoverHandoffState,
  claimDiscoverHandoff, dismissDiscoverHandoff, hasPendingDiscoverHandoff,
  SUPPORTED_ASSESSMENT,
} from '../../services/christianProfile/discoverHandoff';

/**
 * 网页快速探索带回来的那份结果，**归谁**。
 *
 * 它装的是一个人的信仰状况自评：圣经熟悉度、基础教义、灵修实践、事奉参与、
 * 门训意识五项分数。界面上那张卡片写的是
 *
 * > 你在网页上做的 10 题，结果带过来了
 *
 * 可它存在一个不带账号的全局键 `amas_discover_handoff_v1` 上。同一台设备上
 * 换个账号登录，看到的就是上一个人的分数，而且被说成「**你**做的」。
 * App 还会因为它把首屏直接切到「定制化神学」——把别人的测评结果推到你面前。
 *
 * ## 但这份东西的归属确实是不确定的
 *
 * 它在**登录之前**就落盘了（index.tsx 里 render 之前解析 URL）。那一刻不知道
 * 是谁做的，所以既不能直接判给后来登录的人，也不能丢掉 —— 做题的人多半就是
 * 接着注册/登录的那个人，这条转化路径是产品要的。
 *
 * 所以规矩是：
 *
 * ```
 * 没认领   照实说「这台设备上做的，不确定是不是你」，给一个「是我做的」
 * 认领后   才说「你在网页上做的」，并且搬进这个账号自己的桶
 * 关掉     没认领的只记在**当前账号**名下（别替别人关掉），认领过的记在自己那份上
 * 登录前   一切照旧（这时本来就没有账号可分）
 * ```
 *
 * 本机 fixture：只用 localStorage 与那一层，不连后端、不碰真实测评数据。
 */

const setUrl = (search: string) => {
  window.history.replaceState(null, '', `/${search}`);
};
const capture = () => {
  setUrl(`?assessment=${SUPPORTED_ASSESSMENT}&areas=bible:72,service:30`);
  return captureDiscoverHandoff();
};

beforeEach(() => { localStorage.clear(); setScopedIdentity(null); setUrl(''); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); setUrl(''); });

describe('没人认领的那份：不说成「你做的」', () => {
  it('★ 登录后读到的是「未认领」，不是这个账号的', () => {
    capture();                       // 登录前带回来
    setScopedIdentity('userA');
    const st = readDiscoverHandoffState();
    expect(st).not.toBeNull();
    expect(st!.claimed, '还没人认领就不能算这个账号的').toBe(false);
    expect(st!.handoff.areas[0].key).toBe('bible');
  });

  it('★ 认领之后才算这个账号的，并且换个账号看不到', () => {
    capture();
    setScopedIdentity('userA');
    expect(claimDiscoverHandoff()).toBe(true);
    expect(readDiscoverHandoffState()!.claimed).toBe(true);

    setScopedIdentity('userB');
    expect(readDiscoverHandoff(), '乙不该看到甲认领过的结果').toBeNull();
  });

  it('★ 甲把没认领的那张卡关掉，乙那边不受影响', () => {
    capture();
    setScopedIdentity('userA');
    dismissDiscoverHandoff();
    expect(hasPendingDiscoverHandoff()).toBe(false);

    setScopedIdentity('userB');
    expect(hasPendingDiscoverHandoff(), '甲关掉的是自己那一张').toBe(true);
  });

  it('★ 认领不是删除：认领失败时原件仍在', () => {
    capture();
    setScopedIdentity(null);                 // 没有身份，写不进任何账号
    expect(claimDiscoverHandoff()).toBe(false);
    expect(readDiscoverHandoff()).not.toBeNull();
  });
});

describe('界面上的说法', () => {
  it('★ 没认领就不说「你做的」，并给认领入口', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/CustomTheologyView.tsx', 'utf8');
    expect(src).toContain('这台设备上做过一份网页 10 题');
    expect(src).toContain('这是我做的，收进我的档案');
    expect(src).toContain('claimDiscoverHandoff');
  });
});

describe('登录之前照旧', () => {
  it('★ 没有账号时读得到、关得掉（原行为不变）', () => {
    capture();
    expect(readDiscoverHandoff()).not.toBeNull();
    expect(hasPendingDiscoverHandoff()).toBe(true);
    dismissDiscoverHandoff();
    expect(hasPendingDiscoverHandoff()).toBe(false);
  });
});
