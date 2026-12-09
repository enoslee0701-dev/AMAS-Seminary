import React, { useState } from 'react';
import Dialog from './ui/Dialog';
import { LEGAL } from '../content/legal';
import { SCHOOL } from '../content/school';

export type LegalTab = 'data' | 'privacy' | 'terms';

const TABS: { key: LegalTab; label: string }[] = [
  { key: 'data', label: '资料说明' },
  { key: 'privacy', label: '隐私政策' },
  { key: 'terms', label: '用户协议' },
];

const Paragraphs: React.FC<{ text: string; name: string }> = ({ text, name }) => text.trim() ? (
  <>
    {text.trim().split(/\n\s*\n/).map((p, i) => (
      <p key={i} className="mb-4 text-base leading-relaxed text-slate-800 whitespace-pre-line">{p}</p>
    ))}
    <p className="text-sm text-slate-600">版本：{LEGAL.version}</p>
  </>
) : (
  <p className="text-base leading-relaxed text-slate-700">
    {name}还没有发布。App 现在会保存哪些资料，请看「资料说明」。有疑问请写信到 {SCHOOL.email}。
  </p>
);

/** 资料说明、隐私政策、用户协议。正文在 content/legal.ts。 */
const LegalDialog: React.FC<{ onClose: () => void; initial?: LegalTab }> = ({ onClose, initial = 'data' }) => {
  const [tab, setTab] = useState<LegalTab>(initial);
  return (
    <Dialog title="资料与隐私" placement="full" onClose={onClose}>
      <div role="tablist" className="mb-5 grid grid-cols-3 rounded-xl bg-slate-100 p-1">
        {TABS.map(t => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`h-11 rounded-lg text-sm font-semibold ${tab === t.key ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'data' && (
        <dl className="divide-y divide-slate-200">
          {LEGAL.data.map(d => (
            <div key={d.what} className="py-3.5">
              <dt className="text-base font-semibold text-slate-900">{d.what}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-slate-600">{d.where}</dd>
            </div>
          ))}
        </dl>
      )}
      {tab === 'privacy' && <Paragraphs text={LEGAL.privacy} name="隐私政策" />}
      {tab === 'terms' && <Paragraphs text={LEGAL.terms} name="用户协议" />}
    </Dialog>
  );
};

export default LegalDialog;
