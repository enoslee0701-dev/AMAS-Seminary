import React from 'react';
import { REACTIONS, REACTION_LABEL } from '../../../services/liveService';
import type { RoomLive } from './useRoomLive';

/**
 * 语音房 2.0 · 回应（V-06）。设计文档 §6.6。
 * 6 种回应；只显示刚飘过的符号与「近 1 分钟 N 人回应」，**不计榜、不显示谁点得最多**。
 * 祷告室把「代祷中」「阿们」放在最前（§5.1 P0）。
 */

interface Props {
  live: RoomLive;
  showToast: (m: string) => void;
  dark?: boolean;
}

const ReactionBar: React.FC<Props> = ({ live, showToast, dark = true }) => {
  if (live.status !== 'ready') return null;
  const btn = `w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-lg disabled:opacity-50 ${
    dark ? 'bg-white/10' : 'bg-slate-100'}`;
  const hint = `text-xs ${dark ? 'text-white/70' : 'text-slate-600'}`;

  return (
    <div className="flex flex-col gap-1">
      {/* 刚收到的回应：只是飘一下，读屏不念（下面的汇总会念） */}
      <div className="h-6 flex items-center gap-1 overflow-hidden" aria-hidden="true">
        {live.bursts.map(b => (
          <span key={b.id} className="text-base motion-safe:animate-fade-in">{REACTION_LABEL[b.kind].emoji}</span>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide" role="group" aria-label="回应">
          {REACTIONS.map(k => (
            <button key={k} type="button" disabled={live.banned} className={btn} aria-label={REACTION_LABEL[k].text}
              title={REACTION_LABEL[k].text}
              onClick={async () => {
                const r = await live.react(k);
                if (r.ok === false && r.code !== 'RATE_LIMITED') showToast(r.message);
              }}>
              <span aria-hidden="true">{REACTION_LABEL[k].emoji}</span>
            </button>
          ))}
        </div>
        <p role="status" className={`${hint} shrink-0 ml-auto`}>
          {live.reactionPeople > 0 ? `近 1 分钟 ${live.reactionPeople} 人回应` : ''}
        </p>
      </div>
    </div>
  );
};

export default ReactionBar;
