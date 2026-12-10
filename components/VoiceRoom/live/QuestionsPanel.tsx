import React, { useState } from 'react';
import { LIVE_LIMITS, type QuestionView } from '../../../services/liveService';
import type { RoomLive } from './useRoomLive';
import type { StagePerson } from '../stage/StageGrid';
import { useBlocked } from '../../../services/blockList';

/**
 * 语音房 2.0 · 提问（V-06）。设计文档 §6.8。讲道 / 课堂答疑 / 宣教分享用。
 *
 *   写问题（≤ 140 字，可匿名）→ 别人点「我也想问」→ 主持按票数看 → 标「已回答」或请提问人上麦。
 *   匿名的问题对任何人（包括主持）都不显示是谁问的，所以也没有「请上麦」。
 *   本场结束即清空，不存档。
 *   第 2 期：我屏蔽的人署名提的问题不显示（匿名的认不出是谁，照常显示）。
 */

interface Props {
  live: RoomLive;
  isManager: boolean;
  people: ReadonlyMap<string, StagePerson>;
  showToast: (m: string) => void;
  /** 主持「请提问人上麦」：发台上邀请（V-05 的 invite 命令）。 */
  onInvite?: (userId: string) => void;
  /** 讲道「仅邀请」时，主持一键开放举手进入问答（改成申请麦）。不在仅邀请模式时不传。 */
  onOpenHands?: () => void;
  dark?: boolean;
}

const QuestionsPanel: React.FC<Props> = ({ live, isManager, people, showToast, onInvite, onOpenHands, dark = true }) => {
  const [text, setText] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [sending, setSending] = useState(false);
  const blocked = useBlocked();
  if (live.status !== 'ready') return null;
  const questions = live.questions.filter(q => q.mine || !q.userId || !blocked.has(q.userId));

  const len = [...text].length;
  const over = len > LIVE_LIMITS.questionMaxChars;
  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const who = (q: QuestionView) => (q.mine ? '我' : q.anonymous ? '匿名' : q.name || (q.userId && people.get(q.userId)?.name) || '弟兄姊妹');
  const say = (r: { ok: boolean; message?: string }) => { if (!r.ok && r.message) showToast(r.message); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || over || sending) return;
    setSending(true);
    const r = await live.ask(text, anonymous);
    setSending(false);
    if (r.ok === false) showToast(r.message);
    else { setText(''); showToast('问题已提交'); }
  };

  return (
    <section aria-label="提问" className={`rounded-2xl p-3 ${dark ? 'bg-white/5' : 'bg-white border border-slate-200'}`}>
      <div className="flex items-baseline justify-between mb-2">
        <h3 className="text-sm font-bold">提问（{questions.filter(q => !q.answered).length}）</h3>
        <span className={`text-xs ${sub}`}>本场结束即清空</span>
      </div>

      {isManager && onOpenHands && (
        <div className="flex items-center gap-2 mb-3">
          <p className={`flex-1 text-xs ${sub}`}>现在是「仅邀请」。进入问答时可以开放举手，大家举手后由你同意上麦。</p>
          <button type="button" className={small} onClick={onOpenHands}>开放举手</button>
        </div>
      )}
      {questions.length === 0 ? <p className={`text-sm ${sub} py-1`}>还没有问题。</p> : (
        <ul className="space-y-3">
          {questions.map(q => (
            <li key={q.id} className={q.answered ? 'opacity-60' : ''}>
              <p className="text-sm leading-relaxed break-words"><bdi dir="auto">{q.text}</bdi></p>
              <p className={`text-xs mt-1 ${sub}`}>
                {who(q)} · {q.votes} 人也想问{q.answered ? ' · 已回答' : ''}
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                {!q.mine && !q.answered && (
                  <button type="button" aria-pressed={q.votedByMe} disabled={live.banned}
                    className={`${small} ${q.votedByMe ? 'ring-2 ring-blue-500' : ''} disabled:opacity-50`}
                    onClick={async () => say(await live.upvote(q.id, !q.votedByMe))}>
                    {q.votedByMe ? '已点「我也想问」' : '我也想问'}
                  </button>
                )}
                {isManager && (
                  <button type="button" className={small} onClick={async () => say(await live.markAnswered(q.id, !q.answered))}>
                    {q.answered ? '改回未回答' : '标为已回答'}
                  </button>
                )}
                {isManager && onInvite && q.userId && !q.mine && !q.answered && (
                  <button type="button" className={small} onClick={() => onInvite(q.userId!)}>请提问人上麦</button>
                )}
                {(q.mine || isManager) && (
                  <button type="button" className={small} onClick={async () => say(await live.deleteQuestion(q.id))}>删除</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {live.banned ? (
        <p role="status" className={`text-sm mt-3 ${sub}`}>你在本场已被主持禁言，不能提问。</p>
      ) : (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
          <label htmlFor="live-question-input" className="sr-only">写下你的问题</label>
          <textarea id="live-question-input" value={text} onChange={e => setText(e.target.value)} rows={2}
            placeholder="写下你的问题…"
            className={`w-full rounded-2xl px-4 py-3 text-base ${dark ? 'bg-white/10 text-white placeholder-white/50' : 'bg-slate-100 text-slate-900 placeholder-slate-500'}`} />
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm min-h-[44px]">
              <input type="checkbox" checked={anonymous} onChange={e => setAnonymous(e.target.checked)} className="w-5 h-5" />
              匿名提问（主持也看不到是谁）
            </label>
            <span className={`text-xs ml-auto ${over ? 'text-rose-400' : sub}`}>{len} / {LIVE_LIMITS.questionMaxChars}</span>
          </div>
          <button type="submit" disabled={!text.trim() || over || sending}
            className="min-h-[44px] rounded-full bg-blue-600 text-white text-sm font-bold disabled:opacity-50">提交问题</button>
        </form>
      )}
    </section>
  );
};

export default QuestionsPanel;
