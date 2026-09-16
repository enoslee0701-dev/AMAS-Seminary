import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../i18n';

/**
 * 「我的」页那三张统计卡：**没问到的数字不许写成 0**。
 *
 * ## 需求来源与入口
 *
 * ```
 * 需求   PRODUCT_OVERVIEW「主要模块 · 我的（个人档案、成长状态）」；
 *        卡片自己写着「收藏课程 / 收藏图书 / 我的好友」，是三个事实陈述
 * 入口   底部导航「我的」→ 头像下面那一行三张卡（每张都可点，跳到对应页）
 * ```
 *
 * ## 实现现状
 *
 * ```ts
 * const [friendCount, setFriendCount] = useState(0);
 * useEffect(() => {
 *   if (!getAccessToken()) return;                      // 没配后端 / 没登录：直接不问
 *   const [favs, friends, prog] = await Promise.all([
 *     libListFavorites().catch(() => []),
 *     listFriends().catch(() => []),                    // 失败也变成空数组
 *     ...
 *   ]);
 *   setFriendCount(friends.length);
 * }, []);
 * ```
 *
 * 而 `listFriends()` 自己也是「所有失败都回 []」。于是：
 *
 * ```
 * 没配后端 / 没登录   卡片显示「我的好友 0」
 * 503 / 连不上        卡片显示「我的好友 0」
 * ```
 *
 * 两种都是**我们没问到就下的断言**（同 listCourses / listCourseFiles 两处）。
 *
 * 服务层替身，不连后端、不碰真实账号。
 */

const listFriendsMock = vi.fn();
let hasToken = true;

vi.mock('../../services/authService', () => ({
  getAccessToken: () => (hasToken ? 'token' : null),
  getCurrentUser: () => ({ id: 'u1' }),
  updateMe: async () => ({}),
  changePassword: async () => ({}),
}));
vi.mock('../../services/friendsService', () => ({
  listFriends: (...a: unknown[]) => listFriendsMock(...a),
}));
vi.mock('../../services/coursesService', () => ({
  listMyProgress: async () => ({ ok: true, data: {} }),   // C-018：带原因返回
}));
vi.mock('../../services/libraryService', () => ({
  listFavorites: async () => [],
}));
vi.mock('../../services/imageUploadService', async () => {
  const actual = await vi.importActual<typeof import('../../services/imageUploadService')>(
    '../../services/imageUploadService');
  return { ...actual, isBackendConfigured: () => false };
});

import ProfileView from '../../components/ProfileView';

const USER = {
  id: 'u1', name: '张神学生', avatar: '', degree: 'M.Div',
  studentId: '20230045', bio: '愿为主奔跑。', role: 'student',
};

let host: HTMLDivElement;
let root: Root;
const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ProfileView user={USER} favoriteCourseIds={[]} onLogout={() => {}} onNavigate={() => {}} />);
  });
  await settle();
};
/** 「我的好友」那张卡（三张统计卡都是 button）。 */
const friendCard = () => [...host.querySelectorAll('button')]
  .find(b => (b.textContent || '').includes('我的好友')) || null;
const friendCardText = () => friendCard()?.textContent ?? '';
/**
 * 卡片上那个数字是 `AnimatedCounter` 用 requestAnimationFrame 从 0 动到目标值的，
 * 而 happy-dom 下 rAF 不会推进 —— 数字会一直停在 0。那是**跑测环境**的限制，
 * 不是产品问题。所以「问到了是几」改断言 aria-label（它直接由值算出来，
 * 不经动画），这也正是读屏用户拿到的那份。
 */
const friendLabel = () => friendCard()?.getAttribute('aria-label') ?? '';

beforeEach(() => { hasToken = true; listFriendsMock.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { if (root) act(() => root.unmount()); host?.remove(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('「我的」统计卡：没问到就别写数字', () => {
  it('★ 没配后端 / 没登录：好友数写「—」，不是 0', async () => {
    hasToken = false;
    await mount();

    expect(friendCard(), '「我的好友」那张卡不见了').not.toBeNull();
    expect(friendCardText(), '根本没问服务器，却报了个 0').not.toContain('0');
    expect(friendCardText()).toContain('—');
    expect(friendCard()!.getAttribute('aria-label'), '读屏用户也该知道这是没问到')
      .toContain('没能问到服务器');
  });

  it('★ 请求失败（503）：同样写「—」', async () => {
    listFriendsMock.mockResolvedValue({ ok: false, reason: 'unavailable', status: 503 });
    await mount();

    expect(friendCardText(), '请求失败却报了个 0').not.toContain('0');
    expect(friendCardText()).toContain('—');
  });

  it('☐ 问到了、确实一个好友都没有：这时才写 0（护栏）', async () => {
    listFriendsMock.mockResolvedValue({ ok: true, data: [] });
    await mount();

    expect(friendLabel(), '问到了就该给数字').toBe('我的好友 0');
    expect(friendCardText()).not.toContain('—');
  });

  it('☐ 问到了 3 个好友：写 3（护栏）', async () => {
    listFriendsMock.mockResolvedValue({
      ok: true,
      data: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    });
    await mount();

    expect(friendLabel()).toBe('我的好友 3');
    expect(friendCardText()).not.toContain('—');
  });
});
