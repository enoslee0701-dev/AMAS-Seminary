import React, { useState } from 'react';
import { SCHOOL } from '../../../content/school';
import { blockPerson, unblockPerson, useBlocked } from '../../../services/blockList';
import {
  BAN_CHOICES, REPORT_DETAIL_MAX, REPORT_REASONS, banPerson, reportPerson,
  type ReportKind, type ReportReason,
} from '../../../services/roomSafetyService';

/**
 * 对房间里另一个人能做的三件事（语音房第 2 期，设计文档 §6.9；Enos 2026-12-10）。
 * 放在点开麦位 / 点开公屏发言的面板里。
 *
 *   举报…   任何人；选原因 + 可写一句；可顺手屏蔽。主持看得到被举报的是谁、为什么，看不到是谁举报的。
 *   屏蔽    任何人；只影响我自己这台设备：看不到对方的发言、听不到对方的声音。对方不知道。
 *   拉黑…   只有主持；移出本场 + 期限内不能再进（服务器拒绝拉黑房主 / 同工）。
 *
 * 服务器的表还没建时，举报 / 拉黑如实提示「还没开通」；屏蔽不靠服务器，照常能用。
 */

interface Props {
  /** 没有房间号（没连服务器）时只有「屏蔽」。 */
  roomId?: string;
  person: { userId: string; name: string };
  kind: ReportKind;
  isManager: boolean;
  showToast: (m: string) => void;
  /** 做完一件事后关掉外面的面板。 */
  onDone: () => void;
  dark?: boolean;
}

const fmtDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};

const PersonSafetyActions: React.FC<Props> = ({ roomId, person, kind, isManager, showToast, onDone, dark = true }) => {
  const blocked = useBlocked();
  const [mode, setMode] = useState<'menu' | 'report' | 'ban'>('menu');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [days, setDays] = useState<number | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const isBlocked = blocked.has(person.userId);
  const who = person.name;

  const btn = `w-full min-h-[48px] rounded-2xl text-base font-bold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const danger = 'w-full min-h-[48px] rounded-2xl text-base font-bold bg-rose-600 text-white disabled:opacity-50';
  const chip = (on: boolean) => `min-h-[44px] px-3 rounded-full text-sm font-bold ${on
    ? 'bg-blue-600 text-white' : dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const sub = dark ? 'text-white/70' : 'text-slate-600';

  const toggleBlock = () => {
    if (isBlocked) {
      unblockPerson(person.userId);
      showToast(`已取消屏蔽${who}`);
    } else if (blockPerson(person.userId, who)) {
      showToast(`已屏蔽${who}：你看不到对方的发言，也听不到对方的声音。只影响你自己。`);
    } else {
      showToast('没有登录，屏蔽记不下来');
      return;
    }
    onDone();
  };

  const submitReport = async () => {
    if (!roomId || !reason || busy) return;
    setBusy(true);
    const r = await reportPerson(roomId, { targetUserId: person.userId, kind, reason, ...(detail.trim() ? { detail: detail.trim() } : {}) });
    setBusy(false);
    const blockedNow = alsoBlock && !isBlocked && blockPerson(person.userId, who);
    if (r.ok === false) {
      showToast(blockedNow ? `${r.message}。已在你这台设备屏蔽${who}` : r.message);
      if (blockedNow) onDone();
      return;
    }
    const head = r.value.created ? '已举报，主持会看到。谢谢你' : '你已经举报过这个人了';
    showToast(blockedNow ? `${head}；也已屏蔽${who}` : head);
    onDone();
  };

  const submitBan = async () => {
    if (!roomId || days === undefined || busy) return;
    setBusy(true);
    const r = await banPerson(roomId, person.userId, days);
    setBusy(false);
    if (r.ok === false) { showToast(r.message); return; }
    showToast(r.value.until === null ? `已拉黑${who}，直到你解除` : `已拉黑${who}，到 ${fmtDate(r.value.until)} 为止`);
    onDone();
  };

  if (mode === 'report') {
    const len = [...detail].length;
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm font-bold">举报{who}</p>
        <div role="group" aria-label="举报原因" className="flex flex-wrap gap-2">
          {REPORT_REASONS.map(r => (
            <button key={r.id} type="button" aria-pressed={reason === r.id} className={chip(reason === r.id)} onClick={() => setReason(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
        <label htmlFor="report-detail" className={`text-xs ${sub}`}>补充一句（可不写）</label>
        <textarea id="report-detail" value={detail} onChange={e => setDetail(e.target.value)} rows={2}
          className={`w-full rounded-xl p-3 text-base ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`} />
        {len > REPORT_DETAIL_MAX && <p className="text-xs text-rose-400">{len} / {REPORT_DETAIL_MAX}</p>}
        {!isBlocked && (
          <label className="flex items-center gap-2 text-sm min-h-[44px]">
            <input type="checkbox" checked={alsoBlock} onChange={e => setAlsoBlock(e.target.checked)} className="w-5 h-5" />
            同时屏蔽{who}（只影响你自己）
          </label>
        )}
        <p className={`text-xs ${sub}`}>主持看得到被举报的人和原因，看不到是谁举报的。</p>
        {/* App Store 1.2：举报不只到主持手里——情况严重（危及安全、主持本人有问题）可以直接找学院 */}
        <p className={`text-xs ${sub}`}>
          情况严重（如危及安全，或问题出在主持本人），也可以直接写信给学院：
          <a href={`mailto:${SCHOOL.email}?subject=${encodeURIComponent('语音房举报')}`} className="underline underline-offset-2 font-bold">{SCHOOL.email}</a>
        </p>
        <button type="button" className={danger} disabled={!reason || busy || len > REPORT_DETAIL_MAX} onClick={submitReport}>提交举报</button>
        <button type="button" className={btn} onClick={() => setMode('menu')}>返回</button>
      </div>
    );
  }

  if (mode === 'ban') {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm font-bold">拉黑{who}</p>
        <div role="group" aria-label="拉黑多久" className="flex flex-wrap gap-2">
          {BAN_CHOICES.map(c => (
            <button key={c.label} type="button" aria-pressed={days === c.days} className={chip(days === c.days)} onClick={() => setDays(c.days)}>
              {c.label}
            </button>
          ))}
        </div>
        <p className={`text-sm ${sub}`}>拉黑后，{who}会被移出本场，期限内不能再进这个房间。房主和同工不能被拉黑。</p>
        <button type="button" className={danger} disabled={days === undefined || busy} onClick={submitBan}>确定拉黑</button>
        <button type="button" className={btn} onClick={() => setMode('menu')}>返回</button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {roomId && <button type="button" className={btn} onClick={() => setMode('report')}>举报…</button>}
      <button type="button" className={btn} onClick={toggleBlock}>{isBlocked ? '取消屏蔽' : '屏蔽此人'}</button>
      {roomId && isManager && <button type="button" className={btn} onClick={() => setMode('ban')}>拉黑…</button>}
    </div>
  );
};

export default PersonSafetyActions;
