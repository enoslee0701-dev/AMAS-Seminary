import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../../services/scopedLocalStore';
import { loadState, saveState, defaultState, STORAGE_KEY } from '../../../components/PocketTheology/helpers';

/**
 * 口袋神学的本机状态：**一台设备上所有人共用一份**。
 *
 * `helpers.ts` 直接读写全局键 `amas_pt_state`：
 *
 * ```
 * loadState()  localStorage.getItem('amas_pt_state')
 * saveState()  localStorage.setItem('amas_pt_state', …)
 * ```
 *
 * 里面装的是 XP、连续天数、每一关的完成记录、收藏，以及 **journal ——
 * 灵修札记**（用户自己写的东西）。同一台设备换个账号打开口袋神学，
 * 看到的就是上一个人的进度和札记。
 *
 * 更糟的是它还会被推上去：视图每次状态变化都 `schedulePtStatePush(state)`，
 * 于是甲留在本机的那份会被当成**乙的**备份推到乙的账号里。
 *
 * 这一类这个仓已经修过好几处（聊天记录、评估档案、自建群、课程收藏、
 * 事工合作留档），都收口到 services/scopedLocalStore：按账号分桶、写完读回核对、
 * 归属不明的旧字节挪进隔离位**留底不删**。口袋神学是漏掉的一处。
 *
 * 本机 fixture：只用 localStorage 与那一层，不连后端。
 */

const withProgress = () => ({
  ...defaultState(),
  xp: 120,
  streak: { current: 7, longest: 9, lastDate: '2026-09-12' },
  progress: { l1_1: { status: 'completed' as const, score: 100, completedAt: '2026-09-12T00:00:00.000Z' } },
  journal: [{
    id: 'j1', lessonId: 'l1_1', lessonTitle: '神的形象',
    context: '创世记 1:26-28', prompt: '你怎么看自己？',
    text: '今天读到神的形象，想到自己的软弱。', savedAt: '2026-09-12T00:00:00.000Z',
  }],
});

beforeEach(() => { localStorage.clear(); setScopedIdentity(null); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); });

describe('口袋神学的进度与札记要按账号分开', () => {
  it('★ 换个账号看不到上一个人的 XP、连续天数与灵修札记', async () => {
    setScopedIdentity('userA');
    saveState(withProgress());

    setScopedIdentity('userB');
    const asB = loadState();
    expect(asB.xp, '乙看到了甲的 XP').toBe(0);
    expect(asB.streak.current).toBe(0);
    expect(Object.keys(asB.progress)).toHaveLength(0);
    expect(asB.journal ?? [], '灵修札记是最私人的一份').toHaveLength(0);
  });

  it('★ 各存各的：乙存完，甲那份还在', async () => {
    setScopedIdentity('userA');
    saveState(withProgress());

    setScopedIdentity('userB');
    saveState({ ...defaultState(), xp: 5 });
    expect(loadState().xp).toBe(5);

    setScopedIdentity('userA');
    expect(loadState().xp).toBe(120);
    expect((loadState().journal ?? []).length).toBe(1);
  });

  it('★ 旧的全局那份不删：原字节留在隔离位，但不归给任何人', async () => {
    /* 换账号之前装好 App 的人，本机就有一份 amas_pt_state。
       归属不明 —— 不能判给现在登录的这个人，也不能删。 */
    const legacy = JSON.stringify(withProgress());
    localStorage.setItem(STORAGE_KEY, legacy);

    setScopedIdentity('userA');
    const asA = loadState();
    expect(asA.xp, '不把来路不明的旧档判给当前账号').toBe(0);

    const kept = localStorage.getItem(`${STORAGE_KEY}:unclaimed:v1`);
    expect(kept, '旧字节必须留底').toBe(legacy);
  });

  it('★ 没有身份就不写 —— 不往没人认领的地方存', async () => {
    setScopedIdentity(null);
    saveState(withProgress());
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(loadState().xp).toBe(0);
  });
});
