import React, { useState, useEffect } from 'react';
import { scrollBehavior } from '../../../services/motion';
import { GLOSSARY } from '../constants';
import { Search, ChevronRight } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';

const GlossaryView: React.FC<{ expandTerm?: string }> = ({ expandTerm }) => {
  const { setRoute } = usePT();
  const [query, setQuery] = useState('');
  const entries = Object.entries(GLOSSARY).filter(([k]) => !query || k.includes(query));
  useEffect(() => {
    if (expandTerm) {
      const tid = setTimeout(() => {
        const el = document.getElementById(`gloss-${expandTerm}`);
        if (el) el.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      }, 100);
      return () => clearTimeout(tid);
    }
  }, [expandTerm]);
  return (
    <>
      <Header title="神学词典" onBackLocal={() => setRoute({ name: 'home' })} />
      <div className="px-4 py-4">
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={14} />
          <input aria-label="搜索术语" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索术语..." className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-[13px] outline-none focus:ring-2 focus:ring-navy-900/20" />
        </div>
        <div className="space-y-2">
          {entries.length === 0 ? <p className="text-center text-[12px] text-slate-500 py-8">没有匹配的术语</p> : entries.map(([term, info]) => {
            const shouldExpand = expandTerm === term;
            return (
              <details key={term} id={`gloss-${term}`} open={shouldExpand} className="bg-white rounded-2xl border shadow-sm" style={{ borderColor: shouldExpand ? 'rgb(var(--bd-gold-300))' : 'rgb(var(--bd-slate-100))' }}>
                <summary className="px-4 py-3 cursor-pointer flex items-center justify-between">
                  <div className="flex-1 min-w-0 mr-2">
                    <p className="text-[14px] font-extrabold text-slate-900">{term}</p>
                    <p className="text-[12px] text-slate-500 mt-0.5 truncate">{info.brief}</p>
                  </div>
                  <ChevronRight size={14} className="text-slate-300" />
                </summary>
                <div className="px-4 pb-4 border-t border-slate-50 pt-3">
                  <p className="text-[13px] text-slate-700 leading-relaxed">{info.detail}</p>
                  {info.refs && info.refs.length > 0 && (
                    <div className="mt-3 flex flex-wrap" style={{ gap: 6 }}>
                      {info.refs.map(r => <span key={r} className="text-[12px] font-bold bg-gold-50 text-gold-800 px-2 py-1 rounded-full">{r}</span>)}
                    </div>
                  )}
                </div>
              </details>
            );
          })}
        </div>
      </div>
    </>
  );
};

export default GlossaryView;
