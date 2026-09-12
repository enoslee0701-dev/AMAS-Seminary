import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import {
  captureDiscoverHandoff, readDiscoverHandoff, readDiscoverHandoffState,
  claimDiscoverHandoff, dismissDiscoverHandoff, hasPendingDiscoverHandoff,
  readClaimedDiscoverHandoffs, SUPPORTED_ASSESSMENT,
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


describe('第二次测评（监督 event4cda 的反例）', () => {
  /**
   * 上一版把「认领过的那一份」当成唯一真相：认领 + 关掉之后，
   * 后来再从网页带回来的**新结果**永远显示不出来 ——
   * readDiscoverHandoffState 还是那份旧的 20 分，hasPending 恒为 false。
   * 未认领那一路也一样：关闭只记了一个账号级时间戳，于是**以后任何**新交接
   * 都被这一个时间戳挡住。
   *
   * 现在每一份交接有自己的身份（id 由版本 + 时间 + 分数推导），
   * 关闭只针对那一份；新的一份照样能显示、能认领；旧的已认领内容留着不覆盖。
   */
  const captureWith = (value: number) => {
    setUrl(`?assessment=${SUPPORTED_ASSESSMENT}&areas=bible:${value}`);
    return captureDiscoverHandoff();
  };

  it('★ 认领并关掉之后，新带回来的结果仍然显示得出来', () => {
    setScopedIdentity('userA');
    captureWith(20);
    expect(claimDiscoverHandoff()).toBe(true);
    dismissDiscoverHandoff();
    expect(hasPendingDiscoverHandoff()).toBe(false);

    captureWith(80);                       // 又做了一次网页测评
    expect(hasPendingDiscoverHandoff(), '新结果被旧的已认领记录挡住了').toBe(true);
    const st = readDiscoverHandoffState()!;
    expect(st.handoff.areas[0].value).toBe(80);
    expect(st.claimed, '新的这份还没认领').toBe(false);
  });

  it('★ 认领新的一份，不覆盖旧的已认领内容', () => {
    setScopedIdentity('userA');
    captureWith(20);
    claimDiscoverHandoff();
    captureWith(80);
    expect(claimDiscoverHandoff()).toBe(true);

    const all = readClaimedDiscoverHandoffs();
    expect(all.map(h => h.areas[0].value), '两份都要留着').toEqual([20, 80]);
    expect(readDiscoverHandoffState()!.handoff.areas[0].value, '显示最新那份').toBe(80);
  });

  it('★ 未认领时关掉的是那一份，不是以后所有份', () => {
    setScopedIdentity('userA');
    captureWith(20);
    dismissDiscoverHandoff();              // 没认领就关掉
    expect(hasPendingDiscoverHandoff()).toBe(false);

    captureWith(80);
    expect(hasPendingDiscoverHandoff(), '关掉一份不该屏蔽后面的').toBe(true);
    expect(readDiscoverHandoffState()!.handoff.areas[0].value).toBe(80);
  });

  it('★ 关掉的只是当前这一份：回落到自己认领过的那份，再关一次才安静', () => {
    /* 关闭是**针对一份**的。关掉新来的 80 之后，自己先前认领、从没关过的 20
       仍然是自己的记录，照旧显示得出来（要清静就再关一次）。
       这样才不会出现「关掉一份把所有份一起永久屏蔽」——那正是上一版的毛病。 */
    setScopedIdentity('userA');
    captureWith(20);
    claimDiscoverHandoff();
    captureWith(80);
    dismissDiscoverHandoff();              // 关掉未认领的新那份

    const back = readDiscoverHandoffState()!;
    expect(back.claimed).toBe(true);
    expect(back.handoff.areas[0].value).toBe(20);

    dismissDiscoverHandoff();              // 自己那份也关掉
    expect(hasPendingDiscoverHandoff()).toBe(false);
    expect(readClaimedDiscoverHandoffs().map(h => h.areas[0].value), '记录都留着').toEqual([20]);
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
