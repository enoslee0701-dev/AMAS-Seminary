import React from 'react';
import { ChevronLeft } from 'lucide-react';

/**
 * 子页面顶部：返回 + 标题。固定在顶上，正文自己留出空位（pt-20 左右）。
 * 返回键 44×44，读屏念「返回」。
 */
const PageHeader: React.FC<{ title: React.ReactNode; onBack: () => void; trailing?: React.ReactNode }> = ({ title, onBack, trailing }) => (
  <div className="fixed top-0 left-0 right-0 max-w-md mx-auto z-20 bg-white border-b border-slate-200 pt-safe-top">
    <div className="h-14 pl-2 pr-4 flex items-center">
      <button type="button" onClick={onBack} aria-label="返回" className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-slate-900 active:bg-slate-100">
        <ChevronLeft size={24} aria-hidden="true" />
      </button>
      <h2 className="flex-1 min-w-0 truncate font-bold text-lg text-slate-900">{title}</h2>
      {trailing}
    </div>
  </div>
);

export default PageHeader;
