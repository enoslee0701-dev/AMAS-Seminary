import React from 'react';
import type { StageView } from '../../../services/stageService';
import { timerPhase, useNow } from './TimerBadge';

/**
 * 给正在发言的人自己看的时间提醒（V-07）。设计文档 §5.1 接力祷告、§6.7。
 *
 *   最后 30 秒：「还剩 N 秒，请准备结束」
 *   到点：「时间到了，请做结束祷告」；排麦时再加「N 秒后自动请下一位」
 *
 * 到点只提示，不替人断麦（排麦的自动换人由服务器做）。只是轻提示，不响铃、不震动。
 */

export const SOON_SEC = 30;

const SpeakerTimeNotice: React.FC<{ view: StageView; skewMs: number; dark?: boolean }> = ({ view, skewMs, dark = true }) => {
  const t = view.stage.timer;
  const mine = Boolean(t && t.userId === view.me.userId && view.me.seat !== null);
  const now = useNow(mine);
  if (!t || !mine) return null;
  const { left, over, autoAdvanceIn } = timerPhase(t, view.stage.config.micMode, now, skewMs);
  if (!over && left > SOON_SEC) return null;
  const tone = over
    ? 'bg-amber-500/90 text-white'
    : dark ? 'bg-white/10 text-white' : 'bg-amber-50 text-amber-900 border border-amber-200';
  return (
    <p role="status" className={`rounded-2xl px-4 py-2 text-sm font-bold ${tone}`}>
      {over ? '时间到了，请做结束祷告' : `还剩 ${left} 秒，请准备结束`}
      {over && autoAdvanceIn !== null && (autoAdvanceIn > 0 ? `；${autoAdvanceIn} 秒后自动请下一位` : '；正在请下一位')}
    </p>
  );
};

export default SpeakerTimeNotice;
