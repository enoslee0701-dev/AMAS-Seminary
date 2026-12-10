import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { THEME_CONFIGS } from '../VoiceRoom/constants';
import type { Room, RoomType } from '../VoiceRoom/types';
import { canEnterNow, fetchUpcoming, scheduleTimeLabel, type RoomSchedule } from '../../services/scheduleService';
import { buildIcs, saveIcs } from '../../services/ics';

/**
 * 大厅「即将开始」（语音房第 2 期 · 预约，设计文档 §9）。
 *
 * 数据只来自服务器（backend/src/routes/roomSchedules.ts）：主持愿意在大厅显示、没密码、不是宣教分享的预约，
 * 接下来 14 天内，按时间排。
 *   · 加到日历：生成 .ics，由用户自己的日历提醒（提前 10 分钟）；App 里做不到就如实说，请用户记下时间
 *   · 进入：开始前 15 分钟起才出现（再早进去房间里还没人）
 * 没连服务器、预约还没开通（表待建）、没有预约 → 整块不显示；加载失败如实说。
 */

export const UPCOMING_POLL_MS = 120_000;

export function scheduleToRoom(s: RoomSchedule): Room | null {
  const cfg = THEME_CONFIGS[s.theme];
  if (!cfg) return null;
  return {
    id: s.roomId, type: s.theme, label: s.title,
    icon: cfg.icon, color: cfg.color, bg: cfg.bg, desc: cfg.desc,
    action: 'voice', isCustom: true,
  };
}

export async function addScheduleToCalendar(s: RoomSchedule): Promise<string | null> {
  const text = buildIcs({
    uid: `${s.id}@amas-voice-room`,
    title: s.title,
    start: s.startsAt,
    description: `AMAS 语音房 · ${THEME_CONFIGS[s.theme]?.label ?? ''}。到时间打开 App，在「房间」里进入。`,
  });
  const r = await saveIcs(`${s.title.slice(0, 20)}.ics`, text);
  if (r === 'unsupported') return `这台设备不能直接加到日历，请记下时间：${scheduleTimeLabel(s.startsAt)}`;
  if (r === 'downloaded') return '已下载日历文件，打开它就能加到日历';
  return null;
}

interface Props {
  onJoin: (room: Room) => void;
  theme?: RoomType | null;
}

const UpcomingSection: React.FC<Props> = ({ onJoin, theme = null }) => {
  const [items, setItems] = useState<RoomSchedule[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'off'>('loading');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const my = ++seq.current;
    const r = await fetchUpcoming(theme ?? undefined);
    if (my !== seq.current) return;
    setNow(Date.now());
    if (r.ok === false) {
      if (r.code === 'NOT_CONFIGURED' || r.code === 'NOT_READY') { setState('off'); return; }
      setError(r.message);
      setState('error');
      return;
    }
    setItems(r.value);
    setState('ready');
  }, [theme]);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => { if (!document.hidden) void refresh(); }, UPCOMING_POLL_MS);
    return () => { window.clearInterval(poll); seq.current++; };
  }, [refresh]);

  if (state === 'off' || state === 'loading') return null;
  const list = (theme ? items.filter(s => s.theme === theme) : items).filter(s => s.startsAt + 60 * 60_000 > now);
  if (state === 'ready' && list.length === 0) return null;

  return (
    <section aria-labelledby="upcoming-title" className="mb-4">
      <h2 id="upcoming-title" className="mb-2 px-1 text-[16px] font-bold text-slate-900">即将开始</h2>
      {state === 'error' && <p role="status" className="px-1 text-sm text-slate-600">{error}。现在看不到预约。</p>}
      {note && <p role="status" className="px-1 mb-2 text-sm text-slate-700">{note}</p>}
      {state === 'ready' && (
        <ul className="flex flex-col gap-2">
          {list.map(s => {
            const cfg = THEME_CONFIGS[s.theme];
            const room = scheduleToRoom(s);
            if (!cfg || !room) return null;
            const open = canEnterNow(s.startsAt, now);
            return (
              <li key={s.id} className="rounded-2xl bg-white border border-slate-100 p-4">
                <div className="flex items-start gap-3">
                  <cfg.icon size={22} className={`${cfg.color} shrink-0 mt-0.5`} aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[16px] font-bold text-slate-900"><bdi dir="auto" className="truncate">{s.title}</bdi></p>
                    <p className="text-sm text-slate-600 mt-0.5">{cfg.label} · {scheduleTimeLabel(s.startsAt, now)}</p>
                  </div>
                  {open ? (
                    <button type="button" onClick={() => onJoin(room)} aria-label={`进入${s.title}`}
                      className="min-h-[44px] px-4 rounded-full bg-navy-900 text-white text-sm font-bold shrink-0">进入</button>
                  ) : (
                    <button type="button" aria-label={`把${s.title}加到日历`}
                      onClick={async () => { setNote((await addScheduleToCalendar(s)) ?? ''); }}
                      className="min-h-[44px] px-3 rounded-full bg-slate-100 text-slate-800 text-sm font-bold shrink-0 flex items-center gap-1">
                      <CalendarPlus size={16} aria-hidden="true" />加到日历
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default UpcomingSection;
