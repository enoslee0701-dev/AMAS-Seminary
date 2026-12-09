import React from 'react';
import { Leaf } from 'lucide-react';
import type { RoomStage } from '../stage/useRoomStage';
import type { RoomLive } from '../live/useRoomLive';
import { formatClock, timerPhase, useNow } from '../stage/TimerBadge';
import { runStage } from '../stage/stageActions';
import { SILENT_PRAYER_LABEL } from '../themes/catalog';

/**
 * 安静祷告（V-08）。设计文档 §5.1。
 *
 * 主持在「管理台上」点「开始 N 分钟」→ 全员闭麦 + 全房一个共同计时（服务器保存，各端自己倒数）。
 * 这段时间不开麦，各自默祷；到点后一起点「阿们」（就是公屏回应里的阿们，只计人数）。
 * 与祷告室原有的「安静等候」不同：那是只属于自己的计时，不同步给别人。
 */

interface Props {
  stage: RoomStage;
  live: RoomLive;
  showToast: (m: string) => void;
  dark?: boolean;
}

export function isSilentPrayer(stage: RoomStage): boolean {
  const t = stage.view?.stage.timer;
  return Boolean(t && !t.userId && t.label === SILENT_PRAYER_LABEL);
}

const SilentPrayer: React.FC<Props> = ({ stage, live, showToast, dark = false }) => {
  const on = isSilentPrayer(stage);
  const now = useNow(on);
  const v = stage.view;
  if (!on || !v?.stage.timer) return null;
  const { left, over } = timerPhase(v.stage.timer, v.stage.config.micMode, now, stage.skewMs);
  const isManager = v.me.isManager;
  const card = dark ? 'bg-white/10 text-white' : 'bg-emerald-50 text-emerald-950 border border-emerald-200';
  const btn = `min-h-[44px] px-4 rounded-full text-sm font-bold ${dark ? 'bg-white/15 text-white' : 'bg-white text-emerald-900 border border-emerald-300'}`;

  return (
    <section aria-label="安静祷告" className={`rounded-2xl p-4 ${card}`}>
      <div className="flex items-center gap-2">
        <Leaf size={18} aria-hidden="true" />
        <h3 className="text-base font-bold">安静祷告</h3>
        <span role="timer" aria-label={over ? '安静祷告时间到了' : `还剩 ${formatClock(left)}`}
          className="ml-auto text-lg font-bold tabular-nums">{over ? '时间到了' : formatClock(left)}</span>
      </div>
      {over ? (
        <>
          <p className="text-sm mt-2 leading-relaxed">安静祷告结束了。愿意的话，一起说「阿们」。</p>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <button type="button" disabled={live.status !== 'ready' || live.banned} className={`${btn} disabled:opacity-50`}
              onClick={async () => {
                const r = await live.react('amen');
                if (r.ok === false && r.code !== 'RATE_LIMITED') showToast(r.message);
              }}>阿们</button>
            {live.reactionPeople > 0 && <span className="text-xs opacity-80">近 1 分钟 {live.reactionPeople} 人回应</span>}
            {isManager && (
              <button type="button" className={`${btn} ml-auto`}
                onClick={() => { void runStage(stage, { type: 'stop_timer' }, showToast); }}>收起</button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="text-sm mt-2 leading-relaxed">
            这段时间大家都闭麦，各自默祷。可以为下面代祷墙上的事项祷告。
          </p>
          {isManager && (
            <button type="button" className={`${btn} mt-3`}
              onClick={() => { void runStage(stage, { type: 'stop_timer' }, showToast); }}>提前结束</button>
          )}
        </>
      )}
    </section>
  );
};

export default SilentPrayer;
