import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, RefreshCw } from 'lucide-react';
import { THEME_CONFIGS } from '../VoiceRoom/constants';
import { findFormat } from '../VoiceRoom/themes/catalog';
import type { Room, RoomType } from '../VoiceRoom/types';
import { fetchLiveRooms, type LiveRoom } from '../../services/liveDirectoryService';

/**
 * 大厅「正在进行」（V-12，设计文档 §6.1）。
 *
 * 数据只来自服务器（backend/src/routes/directory.ts）：有人在线、我能看到的房间，按在线人数排。
 * 人数都是真数；主持不在线就不写主持名。没连服务器（本地模式）整块不显示；
 * 加载失败如实说，不拿空列表冒充「没有房间」。
 */

export const LIVE_POLL_MS = 30_000;

export function liveRoomToRoom(r: LiveRoom): Room | null {
  const cfg = THEME_CONFIGS[r.theme];
  if (!cfg) return null;
  return {
    id: r.roomId, type: r.theme, label: r.title,
    icon: cfg.icon, color: cfg.color, bg: cfg.bg, desc: cfg.desc,
    action: 'voice', isCustom: true,
    ...(r.locked ? { locked: true } : {}),
    ...(r.format ? { format: r.format } : {}),
    ...(r.notice ? { notice: r.notice } : {}),
  };
}

interface Props {
  onJoin: (room: Room) => void;
  /** 大厅筛选的主题（null = 全部）。按主题向服务器要，不在本机从前 50 间里筛（会漏）。 */
  theme?: RoomType | null;
}

const LiveNowSection: React.FC<Props> = ({ onJoin, theme = null }) => {
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'off'>('loading');
  const [error, setError] = useState('');
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const my = ++seq.current;
    const r = await fetchLiveRooms(theme ?? undefined);
    if (my !== seq.current) return;
    if (r.ok === false) {
      if (r.code === 'NOT_CONFIGURED') { setState('off'); return; }
      setError(r.message);
      setState('error');
      return;
    }
    setRooms(r.value);
    setState('ready');
  }, [theme]);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => { if (!document.hidden) void refresh(); }, LIVE_POLL_MS);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(poll); document.removeEventListener('visibilitychange', onVisible); seq.current++; };
  }, [refresh]);

  if (state === 'off') return null;
  /* 刚换主题、新结果还没回来时，旧结果里别的主题先不显示。 */
  const list = theme ? rooms.filter(r => r.theme === theme) : rooms;

  return (
    <section aria-labelledby="live-now-title" className="mb-4">
      <div className="flex items-center gap-2 mb-2 px-1">
        <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
        <h2 id="live-now-title" className="flex-1 text-[16px] font-bold text-slate-900">正在进行</h2>
        <button type="button" onClick={() => { void refresh(); }} aria-label="刷新正在进行的房间"
          className="w-11 h-11 flex items-center justify-center rounded-full text-slate-600 active:bg-slate-100">
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      </div>
      {state === 'loading' && <p role="status" className="px-1 text-sm text-slate-600">正在加载…</p>}
      {state === 'error' && (
        <p role="status" className="px-1 text-sm text-slate-600">{error}。现在看不到正在进行的房间。</p>
      )}
      {state === 'ready' && list.length === 0 && (
        <p className="px-1 text-sm text-slate-600">
          {theme ? `现在没有正在进行的${THEME_CONFIGS[theme].label}。` : '现在没有正在进行的公开房间。可以进下面的公共房间，或自己开一间。'}
        </p>
      )}
      {state === 'ready' && list.length > 0 && (
        <ul className="flex flex-col gap-2">
          {list.map(r => {
            const room = liveRoomToRoom(r);
            if (!room) return null;
            const cfg = THEME_CONFIGS[r.theme];
            const fmt = findFormat(r.format);
            const facts = [r.hostName ? `主持 ${r.hostName}` : null, `台上 ${r.onStage}`, `在线 ${r.online}`].filter(Boolean).join(' · ');
            return (
              <li key={r.roomId} className="rounded-2xl bg-white border border-slate-100 p-4">
                <div className="flex items-start gap-3">
                  <cfg.icon size={22} className={`${cfg.color} shrink-0 mt-0.5`} aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="flex items-center gap-1.5 text-[16px] font-bold text-slate-900">
                      <bdi dir="auto" className="truncate">{r.title}</bdi>
                      {r.locked && <Lock size={13} className="text-slate-500 shrink-0" aria-label="有密码" />}
                    </p>
                    <p className="text-sm text-slate-600 mt-0.5">{cfg.label}{fmt ? ` · ${fmt.label}` : ''}</p>
                    {r.notice && <p className="text-sm text-slate-700 mt-1"><bdi dir="auto">{r.notice}</bdi></p>}
                    <p className="text-xs text-slate-600 mt-1">{facts}</p>
                  </div>
                  <button type="button" onClick={() => onJoin(room)} aria-label={`进入${r.title}`}
                    className="min-h-[44px] px-4 rounded-full bg-navy-900 text-white text-sm font-bold shrink-0">进入</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default LiveNowSection;
