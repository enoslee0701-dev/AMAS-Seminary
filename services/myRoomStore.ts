/**
 * 「我开的那间语音房」的本机记录。
 *
 * ## 为什么要单独一层
 *
 * 原来这段逻辑直接写在 App.tsx 里，键是不带账号的 `amas_my_room`。
 * 而 `Room` 里有 **password**（私密房的口令），于是同一台设备换个账号登录：
 *
 * ```
 * 乙的「我的房间」直接变成甲开的那间
 * 那份 JSON 里还带着甲设的口令 —— 私密房对乙不再私密
 * 甲登出也带不走它（键上没有归属可言）
 * ```
 *
 * 收口到 services/scopedLocalStore，跟聊天记录、评估档案、口袋神学同一套规矩：
 * 按账号分桶（实际键 `amas_my_room:user:<账号 id>`）、写完读回核对、
 * 没有身份既不读也不写、旧的全局字节挪进 `amas_my_room:unclaimed:v1`
 * **留底不删**（归属不明就不判给任何账号）。
 *
 * 这一层只搬 JSON，不认识 Room 的 `icon`（那是组件里的 React 组件，
 * 本来就序列化不了）——调用方存之前自己去掉、读回来再按 type 配上。
 */
import { readScoped, writeScoped, removeScoped } from './scopedLocalStore';

export const MY_ROOM_KEY = 'amas_my_room';

/** 存下来的那份（不含 icon）。读不出来 / 不是对象就当没有。 */
export function loadMyRoom<T = Record<string, unknown>>(): T | null {
  try {
    const raw = readScoped(MY_ROOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

/**
 * 存这个账号的那间房；传 null 表示关掉（只删自己那份）。
 * 返回是否真的落盘 —— 没有身份或写不进去时是 false，调用方别当成已保存。
 */
export function saveMyRoom(room: Record<string, unknown> | null): boolean {
  if (!room) {
    removeScoped(MY_ROOM_KEY);
    return true;
  }
  try {
    return writeScoped(MY_ROOM_KEY, JSON.stringify(room));
  } catch {
    return false;
  }
}
