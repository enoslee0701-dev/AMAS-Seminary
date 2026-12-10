import React, { useEffect, useState } from 'react';
import Dialog from '../../ui/Dialog';
import type { StagePerson } from '../stage/StageGrid';
import {
  REPORT_REASONS, fetchBans, fetchReports, unbanPerson,
  type ReportKind, type RoomBan, type RoomReport,
} from '../../../services/roomSafetyService';

/**
 * 主持看本房的举报与黑名单（语音房第 2 期，设计文档 §6.9）。从「管理台上」进来。
 *
 *   举报：被举报的是谁、在哪儿（语音 / 公屏 / 提问）、原因、补充的一句、时间。**看不到是谁举报的。**
 *   黑名单：谁、到什么时候；可以解除。解除后对方这一场仍算已移出，下一场才能进（服务器如此）。
 *   服务器的表还没建：如实说「还没开通」。
 */

interface Props {
  roomId: string;
  people: ReadonlyMap<string, StagePerson>;
  showToast: (m: string) => void;
  onClose: () => void;
  dark?: boolean;
}

const KIND_LABEL: Record<ReportKind, string> = { voice: '语音', chat: '公屏', question: '提问', other: '其他' };
const reasonLabel = (id: string) => REPORT_REASONS.find(r => r.id === id)?.label ?? '其他';
const pad = (n: number) => String(n).padStart(2, '0');
const when = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const day = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1} 月 ${d.getDate()} 日`; };

const SafetyAdminDialog: React.FC<Props> = ({ roomId, people, showToast, onClose, dark = true }) => {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; reports: RoomReport[]; bans: RoomBan[] }>({ status: 'loading' });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [r, b] = await Promise.all([fetchReports(roomId), fetchBans(roomId)]);
      if (!alive) return;
      if (r.ok === false) setState({ status: 'error', message: r.message });
      else if (b.ok === false) setState({ status: 'error', message: b.message });
      else setState({ status: 'ready', reports: r.value, bans: b.value });
    })();
    return () => { alive = false; };
  }, [roomId]);

  const nameOf = (id: string) => people.get(id)?.name ?? '不在房间的人';
  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const card = `rounded-2xl px-3 py-2 ${dark ? 'bg-white/5' : 'bg-slate-50'}`;
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;

  const unban = async (userId: string) => {
    const r = await unbanPerson(roomId, userId);
    if (r.ok === false) { showToast(r.message); return; }
    showToast(r.value.stillOutThisSession ? '已解除。对方这一场仍不能再进，下一场可以。' : '已解除');
    setState(s => (s.status === 'ready' ? { ...s, bans: s.bans.filter(x => x.userId !== userId) } : s));
  };

  return (
    <Dialog title="举报与黑名单" onClose={onClose} placement="sheet" tone={dark ? 'dark' : 'light'}>
      {state.status === 'loading' && <p role="status" className={`text-sm ${sub}`}>正在读取…</p>}
      {state.status === 'error' && <p role="alert" className="text-sm">{state.message}</p>}
      {state.status === 'ready' && (
        <div className="flex flex-col gap-4">
          <section aria-label="举报">
            <h3 className="text-sm font-bold mb-2">举报（{state.reports.length}）</h3>
            {state.reports.length === 0 ? <p className={`text-sm ${sub}`}>还没有人举报。</p> : (
              <ul className="flex flex-col gap-2">
                {state.reports.map(r => (
                  <li key={r.id} className={card}>
                    <p className="text-sm font-bold"><bdi dir="auto">{nameOf(r.targetUserId)}</bdi> · {KIND_LABEL[r.kind] ?? '其他'} · {reasonLabel(r.reason)}</p>
                    {r.detail && <p className="text-sm break-words"><bdi dir="auto">{r.detail}</bdi></p>}
                    <p className={`text-xs ${sub}`}>{when(r.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className={`text-xs mt-2 ${sub}`}>看不到是谁举报的。怎么处理由主持决定：可以点对方的麦位或发言，闭麦、禁言、移出或拉黑。</p>
          </section>
          <section aria-label="黑名单">
            <h3 className="text-sm font-bold mb-2">黑名单（{state.bans.length}）</h3>
            {state.bans.length === 0 ? <p className={`text-sm ${sub}`}>没有人被拉黑。</p> : (
              <ul className="flex flex-col gap-2">
                {state.bans.map(b => (
                  <li key={b.userId} className={`${card} flex items-center gap-3`}>
                    <span className="flex-1 min-w-0 text-sm">
                      <bdi dir="auto" className="font-bold">{nameOf(b.userId)}</bdi>
                      <span className={`block text-xs ${sub}`}>{b.until === null ? '直到解除' : `到 ${day(b.until)}`}</span>
                    </span>
                    <button type="button" className={small} aria-label={`解除对${nameOf(b.userId)}的拉黑`} onClick={() => unban(b.userId)}>解除</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
};

export default SafetyAdminDialog;
