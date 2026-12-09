import React, { useState } from 'react';
import { Brain } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { BOARD_LIMITS, memoryReciter, type MemoryBoard } from '../../../services/boardService';
import type { RoomBoard } from './useRoomBoard';
import type { RoomStage } from '../stage/useRoomStage';
import type { StagePerson } from '../stage/StageGrid';

/**
 * 语音房 2.0 · 背经接龙（V-14）。设计文档 §5.3。
 *
 * 主持选本章的一段（最多 30 节）→ 这一段先隐藏 → 台上的人按麦位顺序每人背一节 →
 * 主持点「对」才显示这一节，轮到下一位。看板不存经文：每台设备用自己离线的和合本显示；
 * 主持本机看得到正在背的那一节，好判断对不对。下面的整章经文里，还没揭晓的节也一并遮住。
 */

/** 这一节此刻要不要遮住（在背经范围内、还没揭晓）。 */
export function memoryVerseHidden(b: MemoryBoard | null, num: number): boolean {
  return Boolean(b) && num >= b!.from && num <= b!.to && num - b!.from >= b!.current;
}

/** 整章内容（每项「节号 正文」）→ 节号 → 正文。 */
export function verseTexts(content: readonly string[]): Map<number, string> {
  const m = new Map<number, string>();
  content.forEach((v, i) => {
    const num = Number(v.match(/^\d+/)?.[0] ?? i + 1);
    m.set(num, v.replace(/^\d+\s?/, ''));
  });
  return m;
}

interface Props {
  board: RoomBoard;
  stage: RoomStage;
  people: ReadonlyMap<string, StagePerson>;
  meId: string;
  showToast: (m: string) => void;
  /** 我此刻屏幕上的这一章。 */
  chapter: { book: string; chapter: number; verseCount: number } | null;
  /** 我此刻屏幕上这一章的经文（每项「节号 正文」）。 */
  content: readonly string[];
  onGoTo: (book: string, chapter: number) => void;
  dark?: boolean;
}

const MemoryRelay: React.FC<Props> = ({ board, stage, people, meId, showToast, chapter, content, onGoTo, dark = true }) => {
  const [setup, setSetup] = useState(false);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(5);
  const isManager = Boolean(stage.view?.me.isManager);
  const b = board.state?.board;
  const mem = b?.kind === 'memory' ? b : null;
  if (board.status !== 'ready' || (!mem && (!isManager || b))) return null;

  const name = (id: string | null) => (!id ? '弟兄姊妹' : id === meId ? '我' : people.get(id)?.name ?? '弟兄姊妹');
  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold disabled:opacity-40 ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const primary = 'min-h-[44px] px-4 rounded-full text-sm font-bold bg-blue-600 text-white disabled:opacity-50';
  const field = `min-h-[44px] rounded-xl px-3 text-base ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const say = (r: { ok: boolean; message?: string }) => { if (!r.ok && r.message) showToast(r.message); };
  const readers = (stage.view?.stage.seats ?? []).filter(x => x.userId).map(x => x.userId!);
  const box = `rounded-2xl p-4 ${dark ? 'bg-white/5' : 'bg-white border border-slate-200'}`;

  if (!mem) {
    const n = chapter?.verseCount ?? 0;
    const maxTo = Math.min(n, from + BOARD_LIMITS.memoryMax - 1);
    const nums = (a: number, z: number) => Array.from({ length: Math.max(0, z - a + 1) }, (_, i) => a + i);
    return (
      <section aria-label="背经接龙" className={box}>
        <div className="flex items-center gap-3">
          <Brain size={18} aria-hidden="true" />
          <p className={`flex-1 text-sm ${sub}`}>背经接龙：选几节经文先遮住，台上的人按顺序每人背一节，主持确认背对了再显示。</p>
          <button type="button" className={small} disabled={!chapter} onClick={() => {
            setFrom(1); setTo(Math.min(5, chapter?.verseCount ?? 5)); setSetup(true);
          }}>背经接龙</button>
        </div>
        {setup && chapter && (
          <Dialog title="背经接龙" onClose={() => setSetup(false)} placement="sheet" tone={dark ? 'dark' : 'light'}
            footer={(
              <button type="button" disabled={!readers.length || board.busy || to < from} className={`${primary} w-full min-h-[48px]`}
                onClick={async () => {
                  const r = await board.send({ type: 'set', board: { kind: 'memory', book: chapter.book, chapter: chapter.chapter, from, to, readers } });
                  say(r);
                  if (r.ok) setSetup(false);
                }}>开始（{to - from + 1} 节）</button>
            )}>
            <div className="flex flex-col gap-3">
              <p className="text-base font-bold">{chapter.book} 第 {chapter.chapter} 章</p>
              <div className="flex items-center gap-2">
                <label htmlFor="memory-from" className="text-sm">从第</label>
                <select id="memory-from" className={field} value={from} onChange={e => {
                  const f = Number(e.target.value);
                  setFrom(f);
                  setTo(t => Math.min(Math.max(t, f), f + BOARD_LIMITS.memoryMax - 1, n));
                }}>
                  {nums(1, n).map(v => <option key={v} value={v}>{v}</option>)}
                </select>
                <label htmlFor="memory-to" className="text-sm">节到第</label>
                <select id="memory-to" className={field} value={to} onChange={e => setTo(Number(e.target.value))}>
                  {nums(from, maxTo).map(v => <option key={v} value={v}>{v}</option>)}
                </select>
                <span className="text-sm">节</span>
              </div>
              <p className={`text-xs ${sub}`}>一次最多 {BOARD_LIMITS.memoryMax} 节。</p>
              <p className="text-xs font-bold">背的人（此刻台上，按麦位顺序，每人一节轮流）</p>
              {readers.length
                ? <p className="text-sm">{readers.map(name).join(' → ')}</p>
                : <p className={`text-sm ${sub}`}>台上还没有人。先请大家上麦。</p>}
            </div>
          </Dialog>
        )}
      </section>
    );
  }

  const total = mem.to - mem.from + 1;
  const finished = mem.current >= total;
  const curNum = mem.from + mem.current;
  const reciter = finished ? null : memoryReciter(mem, mem.current);
  const myTurn = reciter === meId;
  const here = Boolean(chapter) && chapter!.book === mem.book && chapter!.chapter === mem.chapter;
  const texts = here ? verseTexts(content) : new Map<number, string>();

  return (
    <section aria-label="背经接龙" className={`${box} ${myTurn ? 'ring-2 ring-amber-400' : ''}`}>
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-bold flex-1">背经接龙 · {mem.book} {mem.chapter}:{mem.from}–{mem.to}</h3>
        <span className={`text-xs ${sub}`}>{finished ? '背完了' : `第 ${mem.current + 1} / ${total} 节`}</span>
      </div>
      <p className="mt-2 text-base font-bold" aria-live="polite">
        {finished ? '这一段背完了，感谢主！' : myTurn ? `轮到你背第 ${curNum} 节` : `${name(reciter)}正在背第 ${curNum} 节`}
      </p>
      <ol className="mt-2 space-y-1">
        {Array.from({ length: total }, (_, i) => {
          const num = mem.from + i;
          const shown = i < mem.current;
          const text = texts.get(num);
          return (
            <li key={num} aria-current={i === mem.current ? 'step' : undefined}
              className={`text-sm leading-relaxed ${i === mem.current ? 'font-bold' : shown ? '' : sub}`}>
              <span className="mr-1.5 text-xs">{num}</span>
              {shown ? (text ? <span className="font-serif">{text}</span> : <span className={sub}>（已背出）</span>)
                : i === mem.current ? '……（正在背）' : '……'}
            </li>
          );
        })}
      </ol>
      {isManager && !finished && here && texts.get(curNum) && (
        <p className={`mt-3 rounded-xl px-3 py-2 text-sm ${dark ? 'bg-black/30' : 'bg-slate-100'}`}>
          <span className="block text-xs font-bold mb-1">只有主持看得到（用来核对）</span>
          <span className="font-serif">{texts.get(curNum)}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-2 mt-3">
        {!here && <button type="button" className={small} onClick={() => onGoTo(mem.book, mem.chapter)}>去第 {mem.chapter} 章</button>}
        {isManager && !finished && (
          <button type="button" className={primary} disabled={board.busy}
            onClick={async () => say(await board.send({ type: 'next' }))}>对，显示这一节</button>
        )}
        {isManager && mem.current > 0 && (
          <button type="button" className={small} disabled={board.busy}
            onClick={async () => say(await board.send({ type: 'prev' }))}>退回上一节</button>
        )}
        {isManager && (
          <button type="button" className={small} onClick={async () => say(await board.send({ type: 'clear' }))}>
            {finished ? '收起' : '结束背经'}
          </button>
        )}
      </div>
    </section>
  );
};

export default MemoryRelay;
