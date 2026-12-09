import React, { useState } from 'react';
import { BookOpen, ChevronRight } from 'lucide-react';
import type { PTDeepDive } from '../types';

const DeepDiveBlock: React.FC<{ dive: PTDeepDive }> = ({ dive }) => {
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-8 pt-6 border-t border-slate-200 animate-fade-in">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white active:scale-[0.99] transition"
        style={{ gap: 8 }}
      >
        <div className="flex items-center" style={{ gap: 8 }}>
          <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center flex-shrink-0">
            <BookOpen size={14} />
          </div>
          <div className="text-left min-w-0">
            <p className="text-[12px] font-black tracking-widest text-amber-700 uppercase">想深入吗</p>
            <p className="text-[12px] font-bold text-slate-700 truncate">{dive.title}</p>
          </div>
        </div>
        <ChevronRight
          size={16}
          className="text-slate-500 flex-shrink-0 transition-transform"
          style={{ transform: open ? 'rotate(90deg)' : 'rotate(0deg)' }}
        />
      </button>
      {open && (
        <div className="mt-3 rounded-xl bg-amber-50/50 border border-amber-100 p-4 animate-fade-in">
          <p className="text-[12px] font-black tracking-widest text-amber-700 uppercase mb-2">{dive.title}</p>
          <p className="text-[14px] text-slate-700 leading-relaxed whitespace-pre-wrap">{dive.content}</p>
          {dive.sources && dive.sources.length > 0 && (
            <div className="mt-3 pt-3 border-t border-amber-100">
              <p className="text-[12px] font-black tracking-widest text-amber-700 uppercase mb-1.5">参考来源</p>
              <div className="flex flex-wrap" style={{ gap: 5 }}>
                {dive.sources.map(s => <span key={s} className="text-[12px] font-bold bg-white text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full">{s}</span>)}
              </div>
            </div>
          )}
          <p className="text-[12px] text-slate-500 mt-3 italic">本段为可选阅读，不影响课程进度。</p>
        </div>
      )}
    </section>
  );
};

export default DeepDiveBlock;
