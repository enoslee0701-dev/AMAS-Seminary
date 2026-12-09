import React, { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import type { StageTimer } from '../../../services/stageService';
import type { StagePerson } from './StageGrid';

/**
 * 共同计时（设计文档 §6.7）。服务器只给开始时间与时长，各端自己倒数，
 * 用服务器时间校正本机时钟偏差。到点只提示「已到时间」，不自动断麦（排麦的自动换人由服务器做）。
 */
export function remainingSec(t: StageTimer, nowMs: number, skewMs: number): number {
  return Math.ceil((t.startedAt + t.durationSec * 1000 - (nowMs + skewMs)) / 1000);
}

export const formatClock = (sec: number): string => {
  const s = Math.max(0, sec);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const TimerBadge: React.FC<{
  timer: StageTimer; skewMs: number; dark?: boolean;
  people?: ReadonlyMap<string, StagePerson>; meId?: string;
}> = ({ timer, skewMs, dark = true, people, meId }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const left = remainingSec(timer, now, skewMs);
  const who = timer.userId ? (timer.userId === meId ? '我' : people?.get(timer.userId)?.name ?? '') : '';
  const over = left <= 0;
  return (
    <span
      role="timer"
      aria-label={`${timer.label}${who ? `（${who}）` : ''}，${over ? '已到时间' : `还剩 ${formatClock(left)}`}`}
      className={`ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
        over ? 'bg-amber-500 text-white' : dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`}
    >
      <Timer size={12} aria-hidden="true" />
      {timer.label}{who ? ` · ${who}` : ''} {over ? '已到时间' : formatClock(left)}
    </span>
  );
};

export default TimerBadge;
