import React, { useEffect, useState } from 'react';
import Dialog from '../../ui/Dialog';
import type { RoomType } from '../types';
import {
  SCHEDULE_LIMITS, cancelSchedule, createSchedule, fetchRoomSchedules, scheduleTimeLabel, type RoomSchedule,
} from '../../../services/scheduleService';
import { addScheduleToCalendar } from '../../community/UpcomingSection';

/**
 * 主持排期（语音房第 2 期 · 预约，设计文档 §9）。从「管理台上」进来。
 *
 *   排一场：名称、日期、时间、要不要在大厅「即将开始」显示
 *   已排的：时间、名称、显示在哪；可以取消，可以加到自己的日历
 *   宣教分享：从不在大厅显示（服务器也强制），这里不给勾选，并说明原因
 *   服务器的表还没建：如实说「预约还没开通」，不给填
 */

interface Props {
  roomId: string;
  theme: RoomType;
  showToast: (m: string) => void;
  onClose: () => void;
  dark?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 输入框里的「日期 + 时间」按这台设备的时区换成时间戳；不合法回 NaN。 */
export function localDateTime(date: string, time: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || !t) return NaN;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2])).getTime();
}

const ScheduleDialog: React.FC<Props> = ({ roomId, theme, showToast, onClose, dark = true }) => {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; items: RoomSchedule[] }>({ status: 'loading' });
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => ymd(new Date(Date.now() + 86_400_000)));
  const [time, setTime] = useState('19:30');
  const isMission = theme === 'mission';
  const [listed, setListed] = useState(!isMission);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    let alive = true;
    void fetchRoomSchedules(roomId).then(r => {
      if (!alive) return;
      setState(r.ok === false ? { status: 'error', message: r.message } : { status: 'ready', items: r.value });
    });
    return () => { alive = false; };
  }, [roomId]);

  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const card = `rounded-2xl px-3 py-2 ${dark ? 'bg-white/5' : 'bg-slate-50'}`;
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const field = `h-11 rounded-full px-4 text-base ${dark ? 'bg-white/10 text-white placeholder-white/50' : 'bg-slate-100 text-slate-900 placeholder-slate-500'}`;

  const submit = async () => {
    if (busy) return;
    const name = title.trim();
    const at = localDateTime(date, time);
    const now = Date.now();
    if (!name || [...name].length > SCHEDULE_LIMITS.titleMax) { setFormError(`名称要 1–${SCHEDULE_LIMITS.titleMax} 个字`); return; }
    if (!Number.isFinite(at) || at <= now + 60_000 || at > now + SCHEDULE_LIMITS.maxAheadDays * 86_400_000) {
      setFormError(`时间要在现在之后、${SCHEDULE_LIMITS.maxAheadDays} 天以内`); return;
    }
    setFormError('');
    setBusy(true);
    const r = await createSchedule(roomId, { title: name, startsAt: at, theme, listed: listed && !isMission });
    setBusy(false);
    if (r.ok === false) { setFormError(r.message); return; }
    setTitle('');
    showToast(`已排上：${scheduleTimeLabel(r.value.startsAt)}「${r.value.title}」`);
    setState(s => (s.status === 'ready'
      ? { ...s, items: [...s.items, r.value].sort((a, b) => a.startsAt - b.startsAt) } : s));
  };

  const cancel = async (item: RoomSchedule) => {
    const r = await cancelSchedule(roomId, item.id);
    if (r.ok === false) { showToast(r.message); return; }
    showToast('已取消这一场');
    setState(s => (s.status === 'ready' ? { ...s, items: s.items.filter(x => x.id !== item.id) } : s));
  };

  const len = [...title.trim()].length;

  return (
    <Dialog title="预约下一场" onClose={onClose} placement="sheet" tone={dark ? 'dark' : 'light'}>
      {state.status === 'loading' && <p role="status" className={`text-sm ${sub}`}>正在读取…</p>}
      {state.status === 'error' && <p role="status" className={`text-sm ${sub}`}>{state.message}</p>}
      {state.status === 'ready' && (
        <div className="flex flex-col gap-3">
          <label htmlFor="schedule-title" className="text-sm font-bold">名称（{SCHEDULE_LIMITS.titleMax} 个字以内）</label>
          <input id="schedule-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={SCHEDULE_LIMITS.titleMax + 4}
            autoComplete="off" placeholder="例如：周三晚上一起祷告" className={field} />
          <div className="flex gap-2">
            <div className="flex-1 flex flex-col gap-1">
              <label htmlFor="schedule-date" className="text-sm font-bold">日期</label>
              <input id="schedule-date" type="date" value={date} onChange={e => setDate(e.target.value)} className={field} />
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <label htmlFor="schedule-time" className="text-sm font-bold">时间</label>
              <input id="schedule-time" type="time" value={time} onChange={e => setTime(e.target.value)} className={field} />
            </div>
          </div>
          {isMission ? (
            <p className={`text-sm ${sub}`}>宣教分享不在大厅显示，只有本房的人看得到这场预约。</p>
          ) : (
            <label className="flex items-center gap-2 text-sm min-h-[44px]">
              <input id="schedule-listed" type="checkbox" checked={listed} onChange={e => setListed(e.target.checked)} className="w-5 h-5" />
              在大厅「即将开始」显示（有密码的房间不会显示）
            </label>
          )}
          {formError && <p role="alert" className="text-sm text-red-400">{formError}</p>}
          <button type="button" disabled={busy || len === 0}
            className="w-full min-h-[48px] rounded-2xl text-base font-bold bg-blue-600 text-white disabled:opacity-50"
            onClick={() => { void submit(); }}>排上</button>
          <p className={`text-xs ${sub}`}>时间按这台设备的时区。到时间不会自动开房，请主持按时进来。</p>

          <p className={`text-xs font-bold mt-3 ${sub}`}>已排的（{state.items.length}）</p>
          {state.items.length === 0 ? <p className="text-sm opacity-70">还没有排期。</p> : (
            <ul className="flex flex-col gap-2">
              {state.items.map(item => (
                <li key={item.id} className={`${card} flex items-center gap-2`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold truncate"><bdi dir="auto">{item.title}</bdi></p>
                    <p className={`text-xs ${sub}`}>{scheduleTimeLabel(item.startsAt)} · {item.listed ? '大厅可见' : '只在本房'}</p>
                  </div>
                  <button type="button" className={small} aria-label={`把${item.title}加到日历`}
                    onClick={async () => { const m = await addScheduleToCalendar(item); if (m) showToast(m); }}>日历</button>
                  <button type="button" className={small} aria-label={`取消${item.title}`} onClick={() => { void cancel(item); }}>取消</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  );
};

export default ScheduleDialog;
