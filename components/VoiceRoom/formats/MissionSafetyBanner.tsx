import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { SAFETY_LIMIT, SAFETY_RULES } from './missionSafety';

/**
 * 宣教分享房顶部的安全模式说明（V-11b，§5.9）。
 * 「挡不住另一台设备录音」这一句始终显示，不折叠——这是设计文档要求必须如实说明的事。
 */
const MissionSafetyBanner: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="安全模式" className="rounded-2xl p-4 bg-cyan-500/10 ring-1 ring-cyan-300/30">
      <div className="flex items-center gap-2">
        <ShieldCheck size={18} aria-hidden="true" className="text-cyan-200" />
        <h3 className="flex-1 text-sm font-bold">安全模式</h3>
        <button type="button" aria-expanded={open} aria-controls="mission-safety-rules"
          className="min-h-[44px] px-3 rounded-full text-sm font-bold bg-white/10 text-white"
          onClick={() => setOpen(o => !o)}>{open ? '收起' : '本房做了什么'}</button>
      </div>
      <p className="mt-2 text-sm text-amber-100">{SAFETY_LIMIT}</p>
      {open && (
        <ul id="mission-safety-rules" className="mt-2 space-y-1 text-sm text-white/80 list-disc pl-5">
          {SAFETY_RULES.map(r => <li key={r}>{r}</li>)}
        </ul>
      )}
    </section>
  );
};

export default MissionSafetyBanner;
