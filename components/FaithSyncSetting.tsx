import React, { useState } from 'react';
import { readFaithChoice, type FaithChoice } from '../services/faithChoice';
import { keepInAccount, keepOnDevice } from '../services/faithSync';

const OPTIONS: { key: FaithChoice; label: string; desc: string }[] = [
  { key: 'device', label: '只留在这台设备', desc: '换手机或卸载 App 后就没有了。' },
  { key: 'account', label: '也存到我的账号', desc: '存在学院服务器，换手机登录后还在。' },
];

/**
 * 信仰测评、成长档案和反思存在哪里，由本人决定。
 * 没选过就只留在这台设备；哪一项都不会预先勾上。
 */
const FaithSyncSetting: React.FC<{ onChanged?: () => void }> = ({ onChanged }) => {
  const [choice, setChoice] = useState(() => readFaithChoice());
  const [busy, setBusy] = useState<FaithChoice | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const pick = async (next: FaithChoice) => {
    if (busy || next === choice) return;
    setBusy(next); setProblem(null);
    const r = await (next === 'account' ? keepInAccount() : keepOnDevice());
    setBusy(null);
    if (r === 'done') { setChoice(next); onChanged?.(); return; }
    setProblem(r === 'offline'
      ? '没有连上学院服务器，账号里那份还没有删除。请联网后再选一次。'
      : '这项选择没能存到这台设备上，请检查存储空间后再试。');
  };

  return (
    <fieldset>
      <legend className="text-base font-semibold text-slate-900">信仰资料存在哪里？</legend>
      <p className="mt-1 mb-3 text-sm leading-relaxed text-slate-600">
        指信仰测评、成长档案、服事记录和反思。{choice === null && '你还没有选择，现在只留在这台设备上。'}
      </p>
      <div className="space-y-2">
        {OPTIONS.map(o => (
          <label
            key={o.key}
            className={`flex items-start gap-3 rounded-xl border px-4 py-3 min-h-[44px] cursor-pointer ${
              choice === o.key ? 'border-navy-900 bg-blue-50' : 'border-slate-300 bg-white'}`}
          >
            <input
              type="radio"
              name="faith-sync"
              checked={choice === o.key}
              disabled={busy !== null}
              onChange={() => { void pick(o.key); }}
              className="mt-0.5 w-5 h-5 shrink-0 accent-navy-900"
            />
            <span>
              <span className="block text-base font-medium text-slate-900">{busy === o.key ? '正在保存…' : o.label}</span>
              <span className="block mt-0.5 text-sm text-slate-600">{o.desc}</span>
            </span>
          </label>
        ))}
      </div>
      {problem && <p role="alert" className="mt-3 text-sm leading-relaxed text-rose-700">{problem}</p>}
    </fieldset>
  );
};

export default FaithSyncSetting;
