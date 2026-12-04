import React from 'react';
import { BADGES } from '../constants';
import { Calendar } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';

const BadgesView: React.FC = () => {
  const { state, setRoute, currentTier } = usePT();
  return (
  <>
    <Header title="我的成就" subtitle="Achievements" onBackLocal={() => setRoute({ name: 'home' })} />
    <div className="px-4 py-4">
      <div className="bg-gradient-to-br from-[#04285F] to-[#0A3878] rounded-2xl p-4 text-white mb-4">
        <p className="text-[12px] font-black tracking-widest text-[#E8C98C] uppercase">{currentTier.title}</p>
        <div className="flex items-end justify-between mt-1">
          <p className="text-[26px] font-black">Lv. {currentTier.lv}</p>
          <p className="text-[14px] font-bold">{state.xp} XP</p>
        </div>
        <div className="h-1.5 bg-white/10 rounded-full mt-3 overflow-hidden">
          <div className="h-full bg-[#E8C98C] rounded-full" style={{ width: currentTier.max === Infinity ? '100%' : `${Math.min(((state.xp - currentTier.min) / (currentTier.max - currentTier.min)) * 100, 100)}%` }} />
        </div>
        <p className="text-[12px] text-white/60 mt-1.5">{currentTier.max === Infinity ? '已达最高等级' : `距下一级还差 ${currentTier.max + 1 - state.xp} XP`}</p>
      </div>
      <p className="text-[12px] font-bold text-slate-500 mb-3">已获得 {state.badges.length} / {BADGES.length}</p>
      <div className="grid grid-cols-3 gap-2.5">
        {BADGES.map(b => {
          const unlocked = state.badges.includes(b.id);
          return (
            <div key={b.id} className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm flex flex-col items-center text-center" style={{ opacity: unlocked ? 1 : 0.4 }}>
              <div className="w-12 h-12 rounded-full flex items-center justify-center mb-2" style={{ background: unlocked ? '#E8C98C' : '#F4F5F8', color: unlocked ? '#04285F' : '#9CA3AF' }}>
                <b.icon size={20} strokeWidth={2.4} />
              </div>
              <p className="text-[12px] font-black text-slate-800 leading-tight">{b.title}</p>
              <p className="text-[12px] text-slate-500 mt-1 leading-tight">{b.description}</p>
            </div>
          );
        })}
      </div>
      <button onClick={() => setRoute({ name: 'weekly' })} className="w-full mt-5 py-3 bg-white border border-slate-200 rounded-2xl text-[13px] font-bold text-slate-700 flex items-center justify-center active:scale-95 transition" style={{ gap: 6 }}>
        <Calendar size={14} className="text-[#04285F]" /> 查看本周回顾
      </button>
    </div>
  </>
);
};

export default BadgesView;
