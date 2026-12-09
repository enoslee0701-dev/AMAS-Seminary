import React, { useState } from 'react';
import { CalendarCheck, X } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { BOARD_LIMITS, type ReadingPlan } from '../../../services/boardService';
import { BIBLE_STRUCTURE } from '../constants';
import type { RoomBoard } from './useRoomBoard';

/**
 * 读经室 · 读经计划（V-17）。设计文档 §5.3 P1：今天读哪几章。
 *
 * 主持排好今天读哪几章、标「现在读到这一章」；每个人自己点「去读」翻过去——
 * 不强制翻页，保留「自己翻页不影响别人」的原约定（要全房一起翻，用原有的「带领大家读」）。
 * 只在服务器内存，与轮流读经 / 背经接龙并存。
 */

type PlanItem = ReadingPlan['items'][number];
const ALL_BOOKS = [...BIBLE_STRUCTURE.OT, ...BIBLE_STRUCTURE.NT];

/** 某卷第 from 到 to 章 → 计划项（夹在这卷的章数内）。 */
export function chapterRange(book: string, from: number, to: number): PlanItem[] {
  const max = ALL_BOOKS.find(b => b.name === book)?.chapters ?? 0;
  const a = Math.max(1, Math.min(from, to)), z = Math.min(max, Math.max(from, to));
  return Array.from({ length: Math.max(0, z - a + 1) }, (_, i) => ({ book, chapter: a + i }));
}

interface Props {
  board: RoomBoard;
  isManager: boolean;
  showToast: (m: string) => void;
  /** 我此刻屏幕上的这一章（「去读」按钮在这一章上变成「在读」）。 */
  here: { book: string; chapter: number } | null;
  onGoTo: (book: string, chapter: number) => void;
  dark?: boolean;
}

const ReadingPlanPanel: React.FC<Props> = ({ board, isManager, showToast, here, onGoTo, dark = true }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<PlanItem[]>([]);
  const [book, setBook] = useState(here?.book ?? '约翰福音');
  const [from, setFrom] = useState(here?.chapter ?? 1);
  const [to, setTo] = useState(here?.chapter ?? 1);
  const plan = board.state?.plan ?? null;
  if (board.status !== 'ready' || (!plan && !isManager)) return null;

  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold disabled:opacity-40 ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const primary = 'min-h-[44px] px-4 rounded-full text-sm font-bold bg-blue-600 text-white disabled:opacity-50';
  const field = `min-h-[44px] rounded-xl px-2 text-base ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const box = `rounded-2xl p-4 ${dark ? 'bg-white/5' : 'bg-white border border-slate-200'}`;
  const send = async (cmd: Parameters<RoomBoard['send']>[0]) => {
    const r = await board.send(cmd);
    if (r.ok === false) showToast(r.message);
    return r.ok;
  };
  const maxCh = ALL_BOOKS.find(b => b.name === book)?.chapters ?? 1;
  const chapters = Array.from({ length: maxCh }, (_, i) => i + 1);
  const openEditor = () => {
    setDraft(plan ? plan.items : []);
    const b = here?.book ?? '约翰福音';
    setBook(b); setFrom(here?.chapter ?? 1); setTo(here?.chapter ?? 1);
    setEditing(true);
  };
  const label = (x: PlanItem) => `${x.book} ${x.chapter}`;
  const room = BOARD_LIMITS.planMax - draft.length;
  const adding = chapterRange(book, from, to);

  const editor = editing && (
    <Dialog title="今天的读经计划" onClose={() => setEditing(false)} placement="sheet" tone={dark ? 'dark' : 'light'}
      footer={(
        <button type="button" disabled={!draft.length || board.busy} className={`${primary} w-full min-h-[48px]`}
          onClick={async () => { if (await send({ type: 'plan_set', items: draft })) setEditing(false); }}>
          保存计划（{draft.length} 章）
        </button>
      )}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="书卷" className={field} value={book} onChange={e => { setBook(e.target.value); setFrom(1); setTo(1); }}>
            {ALL_BOOKS.map(b => <option key={b.name} value={b.name}>{b.name}</option>)}
          </select>
          <label htmlFor="plan-from" className="text-sm">第</label>
          <select id="plan-from" className={field} value={from} onChange={e => { const f = Number(e.target.value); setFrom(f); setTo(t => Math.max(t, f)); }}>
            {chapters.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <label htmlFor="plan-to" className="text-sm">到</label>
          <select id="plan-to" className={field} value={to} onChange={e => setTo(Number(e.target.value))}>
            {chapters.filter(c => c >= from).map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <span className="text-sm">章</span>
          <button type="button" className={small} disabled={adding.length > room}
            onClick={() => setDraft(d => [...d, ...adding])}>加到计划</button>
        </div>
        <p className={`text-xs ${sub}`}>一次最多 {BOARD_LIMITS.planMax} 章，还能加 {room} 章。</p>
        {draft.length > 0 ? (
          <ol className="flex flex-col gap-1" aria-label="计划里的章">
            {draft.map((x, i) => (
              <li key={`${i}-${label(x)}`} className="flex items-center gap-2">
                <span className="flex-1 text-sm">{i + 1}. {label(x)}</span>
                <button type="button" aria-label={`从计划里拿掉「${label(x)}」`} onClick={() => setDraft(d => d.filter((_, j) => j !== i))}
                  className="w-11 h-11 flex items-center justify-center rounded-full"><X size={16} aria-hidden="true" /></button>
              </li>
            ))}
          </ol>
        ) : <p className={`text-sm ${sub}`}>还没有加任何一章。</p>}
      </div>
    </Dialog>
  );

  if (!plan) {
    return (
      <section aria-label="读经计划" className={box}>
        <div className="flex items-center gap-3">
          <CalendarCheck size={18} aria-hidden="true" />
          <p className={`flex-1 text-sm ${sub}`}>读经计划：排好今天读哪几章，大家照着读。</p>
          <button type="button" className={small} onClick={openEditor}>排读经计划</button>
        </div>
        {editor}
      </section>
    );
  }

  const cur = plan.current;
  return (
    <section aria-label="读经计划" className={box}>
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-bold flex-1">今天的读经计划</h3>
        <span className={`text-xs ${sub}`}>{cur >= 0 ? `第 ${cur + 1} / ${plan.items.length} 章` : `共 ${plan.items.length} 章 · 还没开始`}</span>
      </div>
      {cur >= 0 && <p className="mt-2 text-base font-bold" aria-live="polite">现在读：{label(plan.items[cur]!)}</p>}
      <ol className="mt-2 flex flex-col gap-1">
        {plan.items.map((x, i) => {
          const mine = here?.book === x.book && here.chapter === x.chapter;
          return (
            <li key={`${i}-${label(x)}`} aria-current={i === cur ? 'true' : undefined}
              className={`flex items-center gap-2 rounded-xl px-2 ${i === cur ? 'bg-amber-400/20' : ''}`}>
              <span className={`flex-1 py-2 text-sm ${i === cur ? 'font-bold' : i < cur ? 'opacity-60' : ''}`}>
                {i + 1}. {label(x)}{i < cur ? '（读过了）' : i === cur ? '（现在读）' : ''}
              </span>
              {mine
                ? <span className={`text-xs ${sub}`}>在读</span>
                : <button type="button" className={small} aria-label={`去读「${label(x)}」`} onClick={() => onGoTo(x.book, x.chapter)}>去读</button>}
              {isManager && i !== cur && (
                <button type="button" className={small} aria-label={`把「${label(x)}」标为现在读`}
                  onClick={() => { void send({ type: 'plan_goto', index: i }); }}>标为现在读</button>
              )}
            </li>
          );
        })}
      </ol>
      {isManager && (
        <div className="flex flex-wrap gap-2 mt-3">
          {cur + 1 < plan.items.length && (
            <button type="button" className={primary} disabled={board.busy}
              onClick={() => { void send({ type: 'plan_goto', index: cur + 1 }); }}>{cur < 0 ? '开始第一章' : '下一章'}</button>
          )}
          <button type="button" className={small} onClick={openEditor}>改计划</button>
          <button type="button" className={small} onClick={() => { void send({ type: 'plan_clear' }); }}>清空</button>
        </div>
      )}
      {editor}
    </section>
  );
};

export default ReadingPlanPanel;
