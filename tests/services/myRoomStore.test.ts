import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import { loadMyRoom, saveMyRoom, MY_ROOM_KEY } from '../../services/myRoomStore';

/**
 * 「我开的那间语音房」存在哪。
 *
 * App.tsx 原来把它写在不带账号的全局键 `amas_my_room` 上，而 Room 里有
 * **password**（私密房的口令）。同一台设备换个账号登录：
 *
 * ```
 * 乙的 myRoom 直接变成甲开的那间       —— 界面上成了「我的房间」
 * 那份 JSON 里还带着甲设的房间口令      —— 私密房对乙不再私密
 * 甲登出也带不走它（键上没有归属）
 * ```
 *
 * 收口到 services/scopedLocalStore，跟聊天记录、评估档案、口袋神学同一套：
 * 按账号分桶、写完读回核对、没有身份既不读也不写、旧的全局字节挪进隔离位
 * **留底不删**。
 *
 * 本机 fixture：只用 localStorage 与那一层，不连后端、不进真实房间。
 */

const room = (over: Record<string, unknown> = {}) => ({
  id: 'r-1', type: 'prayer', label: '晨祷房', color: 'text-rose-500',
  bg: 'bg-rose-50', desc: '每日晨更', action: 'voice', password: 'secret-123', ...over,
});

beforeEach(() => { localStorage.clear(); setScopedIdentity(null); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); });

describe('我的房间要跟着账号走', () => {
  it('★ 换个账号看不到上一个人的房间，更看不到口令', () => {
    setScopedIdentity('userA');
    expect(saveMyRoom(room())).toBe(true);

    setScopedIdentity('userB');
    expect(loadMyRoom(), '乙不该继承甲开的房间').toBeNull();
    /* 存下来的字节里不能有甲的口令落在乙读得到的地方 */
    const all = Object.keys(localStorage).filter(k => k.includes('userB'));
    expect(all.join('|')).not.toContain('secret-123');
  });

  it('★ 各存各的：甲的那间在，乙的那间也在', () => {
    setScopedIdentity('userA');
    saveMyRoom(room({ id: 'r-a', label: '甲的房' }));
    setScopedIdentity('userB');
    saveMyRoom(room({ id: 'r-b', label: '乙的房' }));

    expect(loadMyRoom()!.id).toBe('r-b');
    setScopedIdentity('userA');
    expect(loadMyRoom()!.id).toBe('r-a');
  });

  it('★ 关掉房间只删自己那份', () => {
    setScopedIdentity('userA');
    saveMyRoom(room({ id: 'r-a' }));
    setScopedIdentity('userB');
    saveMyRoom(room({ id: 'r-b' }));

    saveMyRoom(null);                      // 乙关掉自己的
    expect(loadMyRoom()).toBeNull();
    setScopedIdentity('userA');
    expect(loadMyRoom()!.id, '甲那间不该被一起删掉').toBe('r-a');
  });

  it('★ 旧的全局那份不判给任何人，原字节留底', () => {
    const legacy = JSON.stringify(room({ id: 'r-legacy' }));
    localStorage.setItem(MY_ROOM_KEY, legacy);

    setScopedIdentity('userA');
    expect(loadMyRoom(), '来路不明的旧档不算当前账号的').toBeNull();
    expect(localStorage.getItem(`${MY_ROOM_KEY}:unclaimed:v1`)).toBe(legacy);
  });

  it('★ 没有身份就不写', () => {
    setScopedIdentity(null);
    expect(saveMyRoom(room())).toBe(false);
    expect(localStorage.getItem(MY_ROOM_KEY)).toBeNull();
  });
});
