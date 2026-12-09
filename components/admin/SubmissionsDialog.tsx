import React, { useCallback, useEffect, useState } from 'react';
import Dialog from '../ui/Dialog';
import { listSubmissions, type Submission } from '../../services/cooperationService';
import { failed, failureMessage } from '../../services/apiResult';

/** 管理员看学院收到的表单：入学申请、开具证明、机构合作。 */

const KINDS = ['全部', '入学申请', '开具证明', '机构合作'] as const;
type Kind = typeof KINDS[number];
const kindOf = (s: Submission): Kind => (s.type === '入学申请' || s.type === '开具证明' ? s.type : '机构合作');

const when = (at: number | null) => (at ? new Date(at).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) : '');

const SubmissionsDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [items, setItems] = useState<Submission[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('全部');

  const load = useCallback(async () => {
    setItems(null); setProblem(null);
    const r = await listSubmissions();
    if (failed(r)) setProblem(failureMessage(r.reason, '读取表单'));
    else setItems(r.data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shown = (items ?? []).filter(s => kind === '全部' || kindOf(s) === kind);

  return (
    <Dialog title="收到的表单" placement="full" onClose={onClose}>
      <div role="tablist" aria-label="表单类型" className="grid grid-cols-4 mb-3 border-b border-slate-200">
        {KINDS.map(k => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
            className={`min-h-[44px] text-[15px] border-b-2 ${kind === k ? 'border-navy-900 font-bold text-navy-900' : 'border-transparent text-slate-600'}`}>
            {k}
          </button>
        ))}
      </div>

      {problem && (
        <div role="alert" className="py-4 text-[15px] text-slate-800 leading-relaxed">
          <p>{problem}</p>
          <button type="button" onClick={() => void load()} className="mt-2 min-h-[44px] font-bold text-navy-900">再试一次</button>
        </div>
      )}
      {!items && !problem && <p role="status" className="py-4 text-[15px] text-slate-600">正在读取…</p>}
      {items && shown.length === 0 && <p className="py-4 text-[15px] text-slate-600">还没有收到{kind === '全部' ? '表单' : kind}。</p>}

      <ul className="divide-y divide-slate-200">
        {shown.map(s => (
          <li key={s.id}>
            <details className="group">
              <summary className="list-none py-3 min-h-[60px] cursor-pointer">
                <span className="block text-[15px] font-bold text-slate-900">{s.name}<span className="ml-2 font-normal text-slate-700">{kindOf(s) === '机构合作' ? s.organization : s.type}</span></span>
                <span className="block text-[13px] text-slate-600">{when(s.receivedAt)}</span>
              </summary>
              <div className="pb-4 text-[15px] text-slate-800 leading-relaxed">
                <a href={`mailto:${s.email}`} className="inline-flex items-center min-h-[44px] font-bold text-navy-900 underline underline-offset-2">{s.email}</a>
                {kindOf(s) === '机构合作' && s.type && <p>合作类型：{s.type}</p>}
                <p className="whitespace-pre-wrap break-words">{s.message || '没有填写其他内容。'}</p>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </Dialog>
  );
};

export default SubmissionsDialog;
