import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { usePT } from '../ptContext';

const Header: React.FC<{ title: string; subtitle?: string; onBackLocal?: () => void }> = ({ title, subtitle, onBackLocal }) => {
  const { onBack } = usePT();
  const totalH = 'calc(var(--safe-top) + 56px)';
  return (
    <>
      <div
        className="bg-white border-b border-slate-100 px-4 flex items-center fixed top-0 left-0 right-0 max-w-md mx-auto z-[60] shadow-sm"
        style={{ paddingTop: 'var(--safe-top)', height: totalH }}
      >
        <button aria-label="返回" onClick={onBackLocal || onBack} className="tap p-1 -ml-1 rounded-full text-slate-800"><ArrowLeft size={22} /></button>
        <div className="ml-2 flex-1 min-w-0">
          <h1 className="text-[17px] font-extrabold text-slate-900 truncate leading-none">{title}</h1>
          {subtitle && <p className="text-[12px] text-slate-500 font-bold uppercase tracking-widest mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {/* Spacer so content begins below the fixed header */}
      <div aria-hidden style={{ height: totalH }} />
    </>
  );
};

export default Header;
