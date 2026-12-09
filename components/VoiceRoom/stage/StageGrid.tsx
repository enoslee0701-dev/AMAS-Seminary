import React from 'react';
import { Crown, Lock, MicOff, Plus } from 'lucide-react';
import { initialAvatar } from '../../../services/imageFallback';
import { MIC_MODE_LABEL, type StageSeat, type StageView } from '../../../services/stageService';
import TimerBadge from './TimerBadge';

/**
 * 语音房 2.0 · 台上麦位（V-05）。设计文档 §6.3、§6.4。
 *
 *   主持位（0 号）+ N 个发言位。每个位置显示：头像与名字 / 空位「+」/ 锁 / 闭麦 / 说话光环。
 *
 * 诚实规则：
 *   · 名字只从在线名单取；台上的人刚掉线、名单里还没有时写「弟兄姊妹」，不写编号；
 *   · 说话光环只来自语音引擎的检测（speaking），没连语音就没有光环；
 *   · 语音没开通时不画麦克风图标（不让人以为有声音）。
 */

export interface StagePerson { name: string; avatar: string | null }

interface Props {
  view: StageView;
  people: ReadonlyMap<string, StagePerson>;
  /** 正在说话的人（来自语音引擎）。 */
  speaking: ReadonlySet<string>;
  /** 语音真的可用时才显示闭麦图标。 */
  voiceAvailable: boolean;
  skewMs: number;
  dark?: boolean;
  onSeat: (seat: StageSeat) => void;
}

const nameOf = (people: ReadonlyMap<string, StagePerson>, id: string, me: string) =>
  id === me ? '我' : (people.get(id)?.name ?? '弟兄姊妹');

const StageGrid: React.FC<Props> = ({ view, people, speaking, voiceAvailable, skewMs, dark = true, onSeat }) => {
  const { stage, me } = view;
  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const surface = dark ? 'bg-white/5 border-white/10' : 'bg-white border-slate-200';
  const onStage = stage.seats.filter(s => s.userId).length;

  return (
    <section aria-label="台上" className={`rounded-2xl border px-3 py-3 ${surface}`}>
      <div className="flex items-center gap-2 mb-2">
        <span className={`text-xs font-bold ${sub}`}>台上 {onStage} 人 · {MIC_MODE_LABEL[stage.config.micMode]}</span>
        {stage.timer && <TimerBadge timer={stage.timer} skewMs={skewMs} dark={dark} micMode={stage.config.micMode} people={people} meId={me.userId} />}
      </div>
      <div className="grid grid-cols-5 gap-y-3 gap-x-1">
        {stage.seats.map(seat => {
          const host = seat.index === 0;
          const label = seat.userId
            ? `${host ? '主持位' : `${seat.index} 号麦`}：${nameOf(people, seat.userId, me.userId)}${voiceAvailable && seat.muted ? '，已闭麦' : ''}`
            : seat.locked ? `${seat.index} 号麦已锁定` : host ? '主持位空着' : `${seat.index} 号麦空着`;
          const talking = Boolean(seat.userId && speaking.has(seat.userId));
          const person = seat.userId ? people.get(seat.userId) : undefined;
          return (
            <button
              key={seat.index}
              type="button"
              onClick={() => onSeat(seat)}
              aria-label={label}
              className="flex flex-col items-center gap-1 min-h-[44px] active:opacity-70"
            >
              <span className={`relative w-12 h-12 rounded-full flex items-center justify-center ${
                talking ? 'ring-4 ring-emerald-400' : host ? 'ring-2 ring-amber-400' : ''} ${
                seat.userId ? '' : dark ? 'bg-white/10 border border-dashed border-white/30' : 'bg-slate-100 border border-dashed border-slate-300'}`}
              >
                {seat.userId ? (
                  <img
                    src={person?.avatar || initialAvatar(seat.userId, person?.name ?? '弟兄姊妹')}
                    alt=""
                    className="w-12 h-12 rounded-full object-cover"
                  />
                ) : seat.locked ? (
                  <Lock size={18} className={sub} aria-hidden="true" />
                ) : host ? (
                  <Crown size={18} className={sub} aria-hidden="true" />
                ) : (
                  <Plus size={18} className={sub} aria-hidden="true" />
                )}
                {seat.userId && voiceAvailable && seat.muted && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-slate-700 flex items-center justify-center">
                    <MicOff size={12} className="text-white" aria-hidden="true" />
                  </span>
                )}
              </span>
              <span className={`text-xs w-full text-center truncate ${dark ? 'text-white' : 'text-slate-900'}`}>
                <bdi dir="auto">{seat.userId ? nameOf(people, seat.userId, me.userId) : host ? '主持' : seat.index}</bdi>
              </span>
            </button>
          );
        })}
      </div>
      {stage.queue.length > 0 && (
        <p className={`text-xs mt-3 ${sub}`}>
          举手 {stage.queue.length} 人：{stage.queue.slice(0, 3).map(id => nameOf(people, id, me.userId)).join('、')}
          {stage.queue.length > 3 ? ' 等' : ''}
        </p>
      )}
    </section>
  );
};

export default StageGrid;
