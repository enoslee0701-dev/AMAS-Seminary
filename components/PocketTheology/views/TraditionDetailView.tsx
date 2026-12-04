import React from 'react';
import { TRADITIONS } from '../constants';
import { lessonsOfTradition } from '../helpers';
import { Check, Lock, ChevronRight } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';

const TraditionDetailView: React.FC<{ traditionId: string }> = ({ traditionId }) => {
  const { state, setRoute } = usePT();
  const t = TRADITIONS.find(x => x.id === traditionId);
  if (!t) return null;
  const lessons = lessonsOfTradition(traditionId);
  const Icon = t.icon;
  return (
    <>
      <Header title={t.name} subtitle={t.family} onBackLocal={() => setRoute({ name: 'traditions' })} />
      <div className="px-4 py-4">
        <div className="rounded-2xl p-4 mb-4" style={{ background: t.baseColor }}>
          <div className="flex items-center mb-2" style={{ gap: 10 }}>
            <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 36, height: 36, background: t.titleColor }}>
              <Icon size={18} color="#FFFFFF" strokeWidth={2.4} />
            </div>
            <p className="font-extrabold text-[14px]" style={{ color: t.titleColor }}>{t.shortIntro}</p>
          </div>
          <p className="text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: t.titleColor }}>核心强调</p>
          <div className="flex flex-wrap" style={{ gap: 4 }}>
            {t.coreEmphases.map(e => (
              <span key={e} className="text-[10px] font-bold px-2 py-1 rounded-full" style={{ background: '#FFFFFF', color: t.titleColor }}>{e}</span>
            ))}
          </div>
        </div>
        {t.family !== '共同核心' && (
          <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 mb-3 text-amber-900 text-[11px] leading-relaxed">
            <p className="font-bold mb-0.5">视角说明</p>
            本路线介绍该传统的历史、神学与敬拜实践，不代表平台要求用户接受全部立场。
          </div>
        )}
        <div className="space-y-2">
          {lessons.map(l => {
            const isCompleted = !!state.progress[l.id];
            const isPlayable = !!l.steps;
            return (
              <button key={l.id} onClick={() => isPlayable && setRoute({ name: 'lesson', lessonId: l.id })} disabled={!isPlayable} className="w-full bg-white rounded-xl border border-slate-100 p-3 flex items-center text-left active:scale-[0.99] transition disabled:opacity-60" style={{ gap: 10 }}>
                <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 28, height: 28, background: isCompleted ? '#10B981' : isPlayable ? t.baseColor : '#F4F5F8', color: isCompleted ? '#FFFFFF' : isPlayable ? t.titleColor : '#9CA3AF' }}>
                  {isCompleted ? <Check size={14} strokeWidth={3} /> : isPlayable ? <span className="text-[12px] font-black">{l.order}</span> : <Lock size={12} />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-bold text-slate-900 truncate">{l.title}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">{l.estimatedMinutes} 分钟 · +{l.xpReward} XP {!isPlayable && '· 敬请期待'}</p>
                </div>
                {isPlayable && <ChevronRight size={14} className="text-slate-300 flex-shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
};

export default TraditionDetailView;
