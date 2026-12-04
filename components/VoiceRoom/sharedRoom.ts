import { THEME_CONFIGS } from './constants';
import type { Room, RoomType } from './types';

/**
 * 房间卡片跟着动态发出去时，只带进房需要的几样。
 *
 * 图标是 React 组件，序列化之后就不能渲染了；密码更不能跟着动态公开。
 * 两样都在收到的一侧按房间类型补回来。
 */
export interface SharedRoomPayload {
  id: string;
  type: RoomType;
  label: string;
  custom?: boolean;
  locked?: boolean;
}

export function toSharedRoom(room: Room): SharedRoomPayload {
  return {
    id: room.id,
    type: room.type,
    label: room.label,
    ...(room.isCustom ? { custom: true } : {}),
    ...(room.password || room.locked ? { locked: true } : {}),
  };
}

/** 读不懂的一律返回 null，页面就不画这张卡片。 */
export function fromSharedRoom(raw: unknown): Room | null {
  const r = raw as Partial<SharedRoomPayload & Room> | null | undefined;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) return null;
  const config = r.type ? THEME_CONFIGS[r.type] : undefined;
  if (!config) return null;
  return {
    id: r.id,
    type: r.type!,
    label: typeof r.label === 'string' && r.label ? r.label : config.label,
    icon: config.icon,
    color: config.color,
    bg: config.bg,
    desc: config.desc,
    action: 'voice',
    ...(r.custom || r.isCustom ? { isCustom: true, hostId: r.hostId === 'me' ? 'me' : 'other' } : {}),
    ...(r.locked ? { locked: true } : {}),
  };
}
