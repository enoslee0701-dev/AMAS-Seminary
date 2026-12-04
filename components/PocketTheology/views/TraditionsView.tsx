import React from 'react';
import { TRADITIONS } from '../constants';
import { lessonsOfTradition } from '../helpers';
import { ChevronRight } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';

const TraditionsView: React.FC = () => {
  const { state, setRoute } = usePT();
  return (
  <>
    <Header title="信仰传统路线" subtitle="Traditions" onBackLocal={() => setRoute({ name: 'home' })} />
    <div className="px-4 py-4 space-y-3">
      <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 text-blue-900">
        <p className="text-[12px] font-bold tracking-widest uppercase mb-1">说明</p>
        <p className="text-[12px] leading-relaxed">所有传统使用同一份课程模板呈现，标注「视角」而非定教义高低。共同核心保证合一，宗派路线尊重差异。</p>
      </div>
      {(['共同核心', '更正教', '历史大公'] as const).map(family => {
        const list = TRADITIONS.filter(t => t.family === family);
        if (list.length === 0) return null;
        return (
          <div key={family}>
            <p className="text-[12px] font-black text-slate-500 uppercase tracking-widest mb-2 mt-1 px-1">{family}</p>
            <div className="space-y-2">
              {list.map(t => {
                const lessons = lessonsOfTradition(t.id);
                const done = lessons.filter(l => state.progress[l.id]).length;
                const Icon = t.icon;
                return (
                  <button key={t.id} onClick={() => setRoute({ name: 'traditionDetail', traditionId: t.id })} className="w-full bg-white rounded-2xl p-3 border border-slate-100 shadow-sm flex items-center text-left active:scale-[0.99]" style={{ gap: 12 }}>
                    <div className="flex items-center justify-center rounded-2xl flex-shrink-0" style={{ width: 44, height: 44, background: t.baseColor }}>
                      <Icon size={20} color={t.titleColor} strokeWidth={2.4} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-extrabold text-slate-900 text-[14px] truncate">{t.name}</p>
                      <p className="text-[12px] text-slate-500 leading-tight mt-0.5 line-clamp-2">{t.shortIntro}</p>
                      <p className="text-[12px] text-slate-500 mt-1 font-bold">{done}/{lessons.length} · 审核级 {t.reviewLevel}</p>
                    </div>
                    <ChevronRight size={14} className="text-slate-300 flex-shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  </>
);
};

export default TraditionsView;
