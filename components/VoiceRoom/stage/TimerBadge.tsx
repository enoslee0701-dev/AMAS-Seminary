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

/** 与 backend/src/stage/engine.ts 的 STAGE_LIMITS.autoAdvanceGraceMs 一致：排麦到点后再过 30 秒自动换人。 */
export const AUTO_ADVANCE_GRACE_SEC = 30;

export interface TimerPhase {
  /** 还剩几秒（≤ 0 表示已到时间）。 */
  left: number;
  over: boolean;
  /** 排麦发言计时到点后，再过几秒服务器自动请下一位；不是排麦发言计时为 null。 */
  autoAdvanceIn: number | null;
}

/** 计时现在处在哪一段。排麦 + 给某人计时 = 发言计时，到点 30 秒后服务器自动换人（§6.4 规则 6）。 */
export function timerPhase(t: StageTimer, micMode: string, nowMs: number, skewMs: number): TimerPhase {
  const left = remainingSec(t, nowMs, skewMs);
  const over = left <= 0;
  const speaking = micMode === 'queue' && Boolean(t.userId);
  return { left, over, autoAdvanceIn: speaking && over ? Math.max(0, AUTO_ADVANCE_GRACE_SEC + left) : null };
}

export const formatClock = (sec: number): string => {
  const s = Math.max(0, sec);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** 每秒刷新一次的「现在」。 */
export function useNow(active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  return now;
}

const TimerBadge: React.FC<{
  timer: StageTimer; skewMs: number; dark?: boolean; micMode?: string;
  people?: ReadonlyMap<string, StagePerson>; meId?: string;
}> = ({ timer, skewMs, dark = true, micMode = '', people, meId }) => {
  const now = useNow();
  const { left, over, autoAdvanceIn } = timerPhase(timer, micMode, now, skewMs);
  const who = timer.userId ? (timer.userId === meId ? '我' : people?.get(timer.userId)?.name ?? '') : '';
  const after = autoAdvanceIn !== null ? (autoAdvanceIn > 0 ? ` · ${autoAdvanceIn} 秒后换下一位` : ' · 正在换下一位') : '';
  return (
    <span
      role="timer"
      aria-label={`${timer.label}${who ? `（${who}）` : ''}，${over ? `已到时间${after}` : `还剩 ${formatClock(left)}`}`}
      className={`ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
        over ? 'bg-amber-500 text-white' : dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`}
    >
      <Timer size={12} aria-hidden="true" />
      {timer.label}{who ? ` · ${who}` : ''} {over ? `已到时间${after}` : formatClock(left)}
    </span>
  );
};

export default TimerBadge;
