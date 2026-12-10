import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { PT } from './prayerTheme';
import type { PrayerShare } from '../../services/prayerRoomService';
import { ANSWER_NOTE_MAX, markThanked, setShareAnswered, setShareArchived } from '../../services/prayerAnswerService';

/**
 * 代祷卡片上的「已蒙应允 / 归档」（语音房第 2 期，设计文档 §5.1 P1）。
 *
 *   已蒙应允：卡片上一个记号，作者附的那句感恩的话
 *   一起感恩：我为它祷告过、它蒙应允了 → 提示一次；点「一起感恩」后这台设备上不再提示
 *   作者：标「已蒙应允」（可附一句感恩的话）/ 改回代祷中；作者或主持：归档 / 取消归档
 *   服务器表还没建（answersReady=false）：按钮不出现；已有的记号也不会有
 *   发出超过 90 天：自动收起（§8 到期归档），说明一句，不给「取消归档」
 */

interface Props {
  roomId: string;
  share: PrayerShare;
  isManager: boolean;
  answersReady: boolean;
  /** 这台设备上已经点过「一起感恩」的代祷。 */
  thanked: boolean;
  onThanked: () => void;
  showToast: (m: string) => void;
  /** 改完让代祷墙马上重读。 */
  onChanged: () => void;
}

const PrayerShareAnswer: React.FC<Props> = ({ roomId, share: s, isManager, answersReady, thanked, onThanked, showToast, onChanged }) => {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const answered = s.answeredAt != null;
  const canArchive = answersReady && (s.isMine || isManager) && !s.autoArchived;

  const run = async (p: Promise<{ ok: true } | { ok: false; message: string }>, done: string) => {
    if (busy) return;
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (r.ok === false) { showToast(r.message); return; }
    setOpen(false);
    setNote('');
    showToast(done);
    onChanged();
  };

  const chip = 'inline-flex items-center gap-1 rounded-full px-3 text-[12px] font-bold';
  const len = [...note.trim()].length;

  return (
    <>
      {answered && (
        <div className="mt-2 rounded-xl px-3 py-2" style={{ background: PT.goldWash }}>
          <p className="text-[12px] font-bold inline-flex items-center gap-1" style={{ color: PT.gold }}>
            <Check size={12} aria-hidden="true" />已蒙应允
          </p>
          {s.answerNote && <bdi dir="auto" className="block text-[14px] mt-1" style={{ color: PT.body }}>{s.answerNote}</bdi>}
          {s.didIntercede && !s.isMine && !thanked && (
            <div className="mt-2 flex items-center gap-2">
              <p className="flex-1 text-[12px]" style={{ color: PT.body }}>你曾为这件事祷告，现在蒙应允了。</p>
              <button type="button" className={chip} style={{ minHeight: 44, color: PT.gold, background: PT.card }}
                onClick={() => { markThanked(s.id); onThanked(); showToast('感谢主！'); }}>一起感恩</button>
            </div>
          )}
        </div>
      )}

      {s.autoArchived && (
        <p className="mt-2 text-[12px]" style={{ color: PT.muted }}>发出超过 90 天，已自动收起。</p>
      )}

      {answersReady && (s.isMine || canArchive) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {s.isMine && !answered && (
            <button type="button" className={chip} style={{ minHeight: 44, color: PT.gold, background: PT.goldWash }}
              onClick={() => setOpen(o => !o)} aria-expanded={open}>已蒙应允</button>
          )}
          {s.isMine && answered && (
            <button type="button" disabled={busy} className={chip} style={{ minHeight: 44, color: PT.body, background: PT.neutralWash }}
              onClick={() => run(setShareAnswered(roomId, s.id, false), '已改回代祷中')}>改回代祷中</button>
          )}
          {canArchive && (
            <button type="button" disabled={busy} className={chip} style={{ minHeight: 44, color: PT.body, background: PT.neutralWash }}
              onClick={() => run(setShareArchived(roomId, s.id, !s.archived), s.archived ? '已放回代祷墙' : '已归档，墙上收起来了')}>
              {s.archived ? '取消归档' : '归档'}
            </button>
          )}
        </div>
      )}

      {open && (
        <div className="mt-2 rounded-xl p-3 flex flex-col gap-2" style={{ background: PT.neutralWash }}>
          <label htmlFor={`answer-note-${s.id}`} className="text-[12px] font-bold" style={{ color: PT.navy }}>
            想说一句感恩的话吗？（可以不写，{ANSWER_NOTE_MAX} 字以内）
          </label>
          <textarea id={`answer-note-${s.id}`} value={note} onChange={e => setNote(e.target.value)} rows={2}
            maxLength={ANSWER_NOTE_MAX + 10} className="rounded-xl px-3 py-2 text-[14px]" style={{ background: PT.card, color: PT.body }}
            placeholder="例如：复查结果很好，谢谢大家的代祷" />
          <p className="text-[12px]" style={{ color: PT.muted }}>为它祷告过的人会在代祷墙上看到，一起感恩。</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy || len > ANSWER_NOTE_MAX} className={`${chip} disabled:opacity-50`}
              style={{ minHeight: 44, color: PT.card, background: PT.gold }}
              onClick={() => run(setShareAnswered(roomId, s.id, true, note), '已标为蒙应允，感谢主！')}>确定</button>
            <button type="button" className={chip} style={{ minHeight: 44, color: PT.body, background: PT.card }}
              onClick={() => { setOpen(false); setNote(''); }}>先不标</button>
          </div>
        </div>
      )}
    </>
  );
};

export default PrayerShareAnswer;
