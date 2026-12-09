import React, { useState } from 'react';
import { LESSONS, LEVELS, TRADITIONS } from '../constants';
import { Check, Heart, Brain, BookOpen, ChevronRight } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';

const ReviewView: React.FC = () => {
  const { state, setRoute } = usePT();
  const [tab, setTab] = useState<'all' | 'fav'>('all');
  /* 答错过的排在前面。 */
  const allReviewable = LESSONS.filter(l => state.progress[l.id] && l.steps)
    .sort((a, b) => (state.progress[a.id].score ?? 100) - (state.progress[b.id].score ?? 100));
  const favReviewable = LESSONS.filter(l => state.favorites.includes(l.id) && l.steps);
  const list = tab === 'all' ? allReviewable : favReviewable;
  return (
    <>
      <Header title="复习中心" onBackLocal={() => setRoute({ name: 'home' })} />
      <div className="px-4 py-4">
        {/* Tabs */}
        <div className="flex bg-slate-100 p-1 rounded-2xl mb-4">
          <button
            onClick={() => setTab('all')}
            className="flex-1 py-2 text-[12px] font-black rounded-xl transition-all flex items-center justify-center"
            style={{ background: tab === 'all' ? 'rgb(var(--bg-white))' : 'transparent', color: tab === 'all' ? 'rgb(var(--fg-navy-900))' : 'rgb(var(--fg-slate-400))', boxShadow: tab === 'all' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none', gap: 5 }}
          >
            <Check size={12} strokeWidth={3} /> 全部已学 ({allReviewable.length})
          </button>
          <button
            onClick={() => setTab('fav')}
            className="flex-1 py-2 text-[12px] font-black rounded-xl transition-all flex items-center justify-center"
            style={{ background: tab === 'fav' ? 'rgb(var(--bg-white))' : 'transparent', color: tab === 'fav' ? 'rgb(var(--fg-rose-600))' : 'rgb(var(--fg-slate-400))', boxShadow: tab === 'fav' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none', gap: 5 }}
          >
            <Heart size={12} fill={tab === 'fav' ? 'currentColor' : 'none'} /> 我的收藏 ({favReviewable.length})
          </button>
        </div>

        {list.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-500">
            {tab === 'fav' ? <Heart size={32} className="opacity-40 mb-3" /> : <Brain size={32} className="opacity-40 mb-3" />}
            <p className="text-xs font-bold">{tab === 'fav' ? '还没有收藏任何关卡' : '还没有可复习的内容'}</p>
            <p className="text-[12px] mt-1 text-center max-w-[240px]">{tab === 'fav' ? '在课程顶部点 ♡ 收藏，关卡会出现在这里。' : '先完成第一关吧'}</p>
            <button onClick={() => setRoute({ name: 'home' })} className="mt-5 px-5 py-2 bg-navy-900 text-white rounded-full text-[12px] font-bold">{tab === 'fav' ? '去找课程' : '开始学习'}</button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm mb-4">
              <p className="text-[16px] font-black text-slate-900">
                {tab === 'all' ? `${list.length} 关已学课程可回顾` : `${list.length} 关收藏课程`}
              </p>
              <p className="text-[12px] text-slate-500 mt-1">
                {tab === 'all' ? '回顾不再发 XP，但能加深印象。' : '点击任一关重温或继续学习。'}
              </p>
            </div>
            {list.map(l => {
              const where = l.levelId ? LEVELS.find(x => x.id === l.levelId)?.friendlyTitle : TRADITIONS.find(t => t.id === l.traditionId)?.name;
              const isCompleted = !!state.progress[l.id];
              const isFav = state.favorites.includes(l.id);
              return (
                <button key={l.id} onClick={() => setRoute({ name: 'lesson', lessonId: l.id })} className="w-full bg-white rounded-2xl p-3 border border-slate-100 shadow-sm flex items-center text-left active:scale-[0.99]" style={{ gap: 10 }}>
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${isCompleted ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                    {isCompleted ? <Check size={16} strokeWidth={3} /> : <BookOpen size={14} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center" style={{ gap: 6 }}>
                      <p className="text-[13px] font-bold text-slate-900 truncate">{l.title}</p>
                      {isFav && <Heart size={11} className="text-rose-700 flex-shrink-0" fill="currentColor" />}
                    </div>
                    <p className="text-[12px] text-slate-500 mt-0.5">{where}{!isCompleted && ' · 未学'}{isCompleted && (state.progress[l.id].score ?? 100) < 100 && ` · 答对 ${state.progress[l.id].score}%`}</p>
                  </div>
                  <ChevronRight size={14} className="text-slate-300 flex-shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
};

export default ReviewView;
