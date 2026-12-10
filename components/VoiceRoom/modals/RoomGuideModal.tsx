import React, { useState } from 'react';
import Dialog from '../../ui/Dialog';
import { SAFETY_GUIDE, THEME_CONFIGS } from '../constants';
import type { RoomType } from '../types';

const guideKey = (type: RoomType) => `amas_hide_guide_${type}`;

export function isGuideHidden(type: RoomType): boolean {
  try { return Boolean(localStorage.getItem(guideKey(type))); } catch { return false; }
}

/** 首次进房自动弹一次；之后从「房间设置」里随时能再看。 */
const RoomGuideModal: React.FC<{ type: RoomType; onClose: () => void }> = ({ type, onClose }) => {
  const config = THEME_CONFIGS[type];
  const [dontShowAgain, setDontShowAgain] = useState(() => isGuideHidden(type));

  const close = () => {
    try {
      if (dontShowAgain) localStorage.setItem(guideKey(type), 'true');
      else localStorage.removeItem(guideKey(type));
    } catch { /* 存不了就下次再弹一次 */ }
    onClose();
  };

  return (
    <Dialog
      title={`${config.label}怎么用`}
      onClose={close}
      footer={(
        <button type="button" onClick={close} className="w-full h-12 bg-slate-900 text-white rounded-xl font-bold">
          我明白了
        </button>
      )}
    >
      <p className="text-sm text-slate-600">{config.desc}</p>
      <ol className="mt-4 space-y-3">
        {config.guide.map((tip, i) => (
          <li key={tip} className="flex items-start gap-3 text-sm text-slate-700 leading-relaxed">
            <span aria-hidden="true" className="w-6 h-6 rounded-full bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0">{i + 1}</span>
            <span>{tip}</span>
          </li>
        ))}
      </ol>
      <section aria-label="屏蔽与举报" className="mt-4 rounded-xl bg-slate-50 p-3 space-y-2">
        {SAFETY_GUIDE.map(tip => (
          <p key={tip} className="text-sm text-slate-700 leading-relaxed">{tip}</p>
        ))}
      </section>
      <label className="flex items-center gap-2.5 min-h-[44px] mt-3 text-sm text-slate-600">
        <input type="checkbox" checked={dontShowAgain} onChange={e => setDontShowAgain(e.target.checked)} className="w-5 h-5 accent-navy-900" />
        不再自动弹出
      </label>
    </Dialog>
  );
};

export default RoomGuideModal;
