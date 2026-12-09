import React, { useCallback, useEffect, useState } from 'react';
import Dialog from '../ui/Dialog';
import { fetchPrayerReports, setShareHidden, REPORT_REASON_LABEL, type PrayerReport } from '../../services/prayerRoomService';
import { failed, failureMessage } from '../../services/apiResult';

/** 房间管理员处理举报：看内容摘要与原因，隐藏或恢复。不显示举报人，也不显示匿名作者。 */
const PrayerReportsDialog: React.FC<{ roomId: string; onClose: () => void; onChanged: () => void }> = ({ roomId, onClose, onChanged }) => {
  const [reports, setReports] = useState<PrayerReport[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetchPrayerReports(roomId);
    if (failed(r)) setProblem(failureMessage(r.reason, '读取举报'));
    else { setProblem(null); setReports(r.data.reports); }
  }, [roomId]);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (r: PrayerReport) => {
    setBusy(r.shareId);
    const done = await setShareHidden(roomId, r.shareId, !r.hidden, REPORT_REASON_LABEL[r.reason]);
    if (failed(done)) setProblem(failureMessage(done.reason, r.hidden ? '恢复内容' : '隐藏内容'));
    else { onChanged(); await load(); }
    setBusy(null);
  };

  return (
    <Dialog title="收到的举报" placement="sheet" onClose={onClose}>
      {problem && <p role="alert" className="pb-3 text-[16px] text-rose-800 leading-relaxed">{problem}</p>}
      {!reports && !problem && <p role="status" className="py-4 text-[16px] text-slate-600">正在读取…</p>}
      {reports?.length === 0 && <p className="py-4 text-[16px] text-slate-600">没有收到举报。</p>}
      <ul className="divide-y divide-slate-200">
        {reports?.map(r => (
          <li key={r.id} className="py-3 flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-[16px] text-slate-900 leading-relaxed break-words">{r.excerpt}</p>
              <p className="mt-1 text-[14px] text-slate-600">{REPORT_REASON_LABEL[r.reason]}{r.hidden && ' · 已隐藏'}</p>
            </div>
            <button type="button" disabled={busy === r.shareId} onClick={() => void toggle(r)}
              className="shrink-0 min-h-[44px] px-4 rounded-xl border border-slate-300 text-[16px] font-bold text-slate-800 disabled:opacity-60">
              {r.hidden ? '恢复' : '隐藏'}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
};

export default PrayerReportsDialog;
