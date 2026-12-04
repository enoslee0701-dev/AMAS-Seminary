import React from 'react';
import { TOPICS } from '../constants';
import { Layers, ChevronRight } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';

const TopicsView: React.FC = () => {
  const { setRoute } = usePT();
  return (
  <>
    <Header title="宗派比较专题" subtitle="Comparison Topics" onBackLocal={() => setRoute({ name: 'home' })} />
    <div className="px-4 py-4 space-y-3">
      <div className="bg-purple-50 border border-purple-100 rounded-2xl p-4 text-purple-900">
        <p className="text-[12px] font-bold tracking-widest uppercase mb-1">中性原则</p>
        <p className="text-[12px] leading-relaxed">同一主题，多个传统的视角并列呈现。语言中性，不做攻击。意在「理解差异」，不是「判定对错」。</p>
      </div>
      {TOPICS.map(topic => {
        const ready = topic.views.length > 0;
        return (
          <button key={topic.id} onClick={() => ready && setRoute({ name: 'topicDetail', topicId: topic.id })} disabled={!ready} className="w-full bg-white rounded-2xl p-4 border border-slate-100 shadow-sm flex items-center text-left active:scale-[0.99] disabled:opacity-50" style={{ gap: 12 }}>
            <div className="flex items-center justify-center rounded-2xl bg-purple-50 text-purple-700 flex-shrink-0" style={{ width: 44, height: 44 }}><Layers size={20} /></div>
            <div className="flex-1 min-w-0">
              <p className="font-extrabold text-slate-900 text-[14px]">{topic.title}</p>
              <p className="text-[12px] text-slate-500 mt-0.5 line-clamp-2">{topic.intro}</p>
              <p className="text-[12px] text-slate-500 mt-1 font-bold">{ready ? `${topic.views.length} 个视角` : '敬请期待'}</p>
            </div>
            {ready && <ChevronRight size={14} className="text-slate-300 flex-shrink-0" />}
          </button>
        );
      })}
    </div>
  </>
);
};

export default TopicsView;
