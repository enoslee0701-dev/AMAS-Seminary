import { useEffect, useState } from 'react';
import { fetchRoomProfile, type HostRoomProfile } from '../../services/liveDirectoryService';

/**
 * 第 2 期 · 房间资料持久化：成员进房后，读主持现在的标题和公告（服务器上本场登记的，或存下来的）。
 *
 * 成员手里的房间资料来自分享卡片 / 预约 / 大厅，可能是旧的；主持改了标题或公告，这里每分钟看一次。
 * 读不到（没连服务器、表还没建、网络不好）就是 null，界面照旧用手里的那份，不猜。
 */

export const HOST_PROFILE_POLL_MS = 60_000;

export function useHostProfile(roomId: string, enabled: boolean): HostRoomProfile | null {
  const [profile, setProfile] = useState<HostRoomProfile | null>(null);

  useEffect(() => {
    setProfile(null);
    if (!enabled) return;
    let alive = true;
    const load = async () => {
      const r = await fetchRoomProfile(roomId);
      if (alive && r.ok) setProfile(r.value.profile);
    };
    void load();
    const poll = window.setInterval(() => { if (!document.hidden) void load(); }, HOST_PROFILE_POLL_MS);
    return () => { alive = false; window.clearInterval(poll); };
  }, [roomId, enabled]);

  return profile;
}
