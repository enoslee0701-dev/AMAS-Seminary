import React from 'react';
import { useThemePref, type ThemePref } from '../../services/theme';

const OPTIONS: Array<{ value: ThemePref; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

/** 「设置」里的外观一行：跟随系统 / 浅色 / 深色，点了立即生效（U-05）。 */
const AppearanceSetting: React.FC = () => {
  const [pref, setPref] = useThemePref();
  return (
    <div className="w-full px-4 py-3 rounded-xl border border-slate-100">
      <p id="appearance-label" className="text-sm font-medium">外观</p>
      <p className="text-[12px] text-slate-600 mt-0.5">深色适合夜里读经、上课</p>
      <div role="group" aria-labelledby="appearance-label" className="mt-2 grid grid-cols-3 bg-slate-100 p-0.5 rounded-lg text-[14px] font-bold">
        {OPTIONS.map(o => (
          <button
            key={o.value}
            type="button"
            onClick={() => setPref(o.value)}
            aria-pressed={pref === o.value}
            className={`min-h-[44px] flex items-center justify-center rounded-lg transition-colors ${pref === o.value ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
};

export default AppearanceSetting;
