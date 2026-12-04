import React from 'react';
import { TOPICS, TRADITIONS } from '../constants';
import { usePT } from '../ptContext';
import Header from './Header';

const TopicDetailView: React.FC<{ topicId: string }> = ({ topicId }) => {
  const { setRoute } = usePT();
  const topic = TOPICS.find(t => t.id === topicId);
  if (!topic) return null;
  return (
    <>
      <Header title={topic.title} subtitle="多视角对照" onBackLocal={() => setRoute({ name: 'topics' })} />
      <div className="px-4 py-4">
        <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm mb-4">
          <p className="text-[12px] font-black text-slate-500 uppercase tracking-widest mb-1">主题简介</p>
          <p className="text-[14px] text-slate-700 leading-relaxed">{topic.intro}</p>
        </div>
        <div className="space-y-2.5">
          {topic.views.map(v => {
            const trad = TRADITIONS.find(t => t.id === v.traditionId);
            if (!trad) return null;
            const Icon = trad.icon;
            return (
              <div key={v.traditionId} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
                <div className="flex items-center mb-2" style={{ gap: 8 }}>
                  <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 28, height: 28, background: trad.baseColor }}>
                    <Icon size={14} color={trad.titleColor} strokeWidth={2.5} />
                  </div>
                  <p className="text-[12px] font-black" style={{ color: trad.titleColor }}>{trad.name} 视角</p>
                </div>
                <p className="text-[13px] text-slate-700 leading-relaxed">{v.summary}</p>
              </div>
            );
          })}
        </div>
        <p className="text-[12px] text-slate-500 text-center mt-4 leading-relaxed">本专题为「认识差异」用途，不代表 AMAS 立场，亦不构成攻击性比较。</p>
      </div>
    </>
  );
};

export default TopicDetailView;
