import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import FaithSyncSetting from './FaithSyncSetting';
import LegalDialog from './LegalDialog';
import { SCHOOL } from '../content/school';
import { isGrowthSyncAvailable } from '../services/growthSyncService';
import { collectMyData, saveMyData, type SaveOutcome } from '../services/myData';
import type { UserProfile } from '../types';

const OUTCOME: Record<SaveOutcome, string> = {
  shared: '已导出。',
  downloaded: '已下载到这台设备。',
  copied: '已复制。粘贴到备忘录或邮件里就能保存。',
  cancelled: '',
  failed: '没有导出成功，请换浏览器打开后再试。',
};

const ROW = 'w-full min-h-[48px] px-4 py-3 rounded-xl border border-slate-200 flex items-center justify-between text-left text-base font-medium text-slate-900 active:bg-slate-50 disabled:opacity-60';

/** 设置 → 隐私设置。只放真的起作用的东西。 */
const PrivacyPanel: React.FC<{ user: UserProfile }> = ({ user }) => {
  const [legalOpen, setLegalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const exportData = async () => {
    setBusy(true); setNote('');
    try { setNote(OUTCOME[await saveMyData(await collectMyData(user))]); }
    catch { setNote(OUTCOME.failed); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-5 pb-2">
      {isGrowthSyncAvailable() && <FaithSyncSetting />}

      <div className="space-y-2">
        <button type="button" onClick={() => setLegalOpen(true)} className={ROW}>
          App 会保存哪些资料<ChevronRight size={18} className="text-slate-500" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => { void exportData(); }} disabled={busy} className={ROW}>
          {busy ? '正在整理…' : '导出我的资料'}<ChevronRight size={18} className="text-slate-500" aria-hidden="true" />
        </button>
        {note && <p role="status" className="px-1 text-sm text-slate-700">{note}</p>}
      </div>

      <p className="text-sm leading-relaxed text-slate-600">
        要清除信仰测评和成长档案，请在「定制化神学」里点「撤销评估」。要删除整个账号，请写信到 {SCHOOL.email}。
      </p>
      {legalOpen && <LegalDialog onClose={() => setLegalOpen(false)} />}
    </div>
  );
};

export default PrivacyPanel;
