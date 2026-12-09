/**
 * 内部 roomId → LiveKit room name（Phase 4B §3）。唯一的映射入口。
 *
 * 前缀沿用 `amas_prayer_`：已在用的映射不改，所有主题房共用（改前缀会让正在连着的人对不上房间）。
 * 内部 roomId 不含姓名、email、主题或代祷正文。
 *
 * 独立成无依赖模块：routes/voice.ts 会打开数据库，纯逻辑模块（stage/livekitSync）不该为一个字符串函数连带它。
 */
export const VOICE_ROOM_PREFIX = 'amas_prayer_';

export function toLiveKitRoomName(roomId: string): string {
  return (VOICE_ROOM_PREFIX + roomId).replace(/[^A-Za-z0-9_\-:.]/g, '_').slice(0, 64);
}
