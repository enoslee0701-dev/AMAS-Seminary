import { useEffect, useRef } from 'react';
import { setRoomSafety } from '../../../services/roomAliasService';

/**
 * 宣教分享房（V-DEC5）：房主在这里向服务器声明安全模式——服务器只在这样的房间收化名。
 * 切成别的主题时关掉（服务器把本房化名全部作废）；从来没声明过就不发「关掉」。
 * @param enabled 只有房主、且连着服务器时为 true。
 */
export function useDeclareSafety(roomId: string, enabled: boolean, safety: boolean): void {
  const declared = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    if (safety) { declared.current = true; void setRoomSafety(roomId, true); }
    else if (declared.current) { declared.current = false; void setRoomSafety(roomId, false); }
  }, [roomId, enabled, safety]);
}
