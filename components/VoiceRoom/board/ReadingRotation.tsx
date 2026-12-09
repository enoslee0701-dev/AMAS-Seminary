import React, { useState } from 'react';
import { BookOpen } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { rotationSegments, type RotationBoard, type Segment } from '../../../services/boardService';
import type { RoomBoard } from './useRoomBoard';
import type { RoomStage } from '../stage/useRoomStage';
import type { StagePerson } from '../stage/StageGrid';

/**
 * 语音房 2.0 · 轮流读经（V-09）。设计文档 §5.3。
 *
 * 主持定本章 → 经节按顺序分给台上的人（每人 N 节，轮转到本章读完）→ 读到谁，谁的那几节高亮，
 * 本人点「读完了」轮到下一位。主持可以替人点、可以结束。读的人取自此刻台上的人（按麦位顺序）。
 */

export function currentSegment(b: RotationBoard): Segment | null {
  return rotationSegments(b)[b.current] ?? null;
}

interface Props {
  board: RoomBoard;
  stage: RoomStage;
  people: ReadonlyMap<string, StagePerson>;
  meId: string;
  showToast: (m: string) => void;
  /** 我此刻屏幕上的这一章（开始轮读时就读它）。verseCount 取自已加载的正文。 */
  chapter: { book: string; chapter: number; verseCount: number } | null;
  /** 我屏幕上不是轮读那一章时，「去第 N 章」。 */
  onGoTo: (book: string, chapter: number) => void;
  dark?: boolean;
}

const PER_PERSON = [2, 3, 5, 8];

const ReadingRotation: React.FC<Props> = ({ board, stage, people, meId, showToast, chapter, onGoTo, dark = true }) => {
  const [setup, setSetup] = useState(false);
  const [per, setPer] = useState(5);
  const isManager = Boolean(stage.view?.me.isManager);
  const b = board.state?.board;
  const rot = b?.kind === 'rotation' ? b : null;
  if (board.status !== 'ready' || (!rot && (!isManager || b))) return null;

  const name = (id: string) => (id === meId ? '我' : people.get(id)?.name ?? '弟兄姊妹');
  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold disabled:opacity-40 ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const primary = 'min-h-[44px] px-4 rounded-full text-sm font-bold bg-blue-600 text-white disabled:opacity-50';
  const say = (r: { ok: boolean; message?: string }) => { if (!r.ok && r.message) showToast(r.message); };
  const readers = (stage.view?.stage.seats ?? []).filter(x => x.userId).map(x => x.userId!) ;

  if (!rot) {
    return (
      <section aria-label="轮流读经" className={`rounded-2xl p-4 ${dark ? 'bg-white/5' : 'bg-white border border-slate-200'}`}>
        <div className="flex items-center gap-3">
          <BookOpen size={18} aria-hidden="true" />
          <p className={`flex-1 text-sm ${sub}`}>轮流读经：把这一章按顺序分给台上的人读。</p>
          <button type="button" className={small} disabled={!chapter} onClick={() => setSetup(true)}>轮流读经</button>
        </div>
        {setup && chapter && (
          <Dialog title="轮流读经" onClose={() => setSetup(false)} placement="sheet" tone={dark ? 'dark' : 'light'}
            footer={(
              <button type="button" disabled={!readers.length || board.busy} className={`${primary} w-full min-h-[48px]`}
                onClick={async () => {
                  const r = await board.send({ type: 'set', board: { kind: 'rotation', book: chapter.book, chapter: chapter.chapter,
                    verseCount: chapter.verseCount, perPerson: per, readers } });
                  say(r);
                  if (r.ok) setSetup(false);
                }}>开始</button>
            )}>
            <div className="flex flex-col gap-3">
              <p className="text-base font-bold">{chapter.book} 第 {chapter.chapter} 章 · 共 {chapter.verseCount} 节</p>
              <p className="text-xs font-bold">每人读几节</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="每人读几节">
                {PER_PERSON.map(n => (
                  <button key={n} type="button" aria-pressed={per === n}
                    className={`min-h-[44px] px-4 rounded-full text-sm font-bold border ${per === n ? 'bg-blue-600 border-blue-600 text-white' : dark ? 'border-white/20 text-white' : 'border-slate-300 text-slate-900'}`}
                    onClick={() => setPer(n)}>{n} 节</button>
                ))}
              </div>
              <p className="text-xs font-bold">读的人（此刻台上，按麦位顺序）</p>
              {readers.length
                ? <p className="text-sm">{readers.map(name).join(' → ')}</p>
                : <p className={`text-sm ${sub}`}>台上还没有人。先请大家上麦（自由麦可以直接坐上去）。</p>}
            </div>
          </Dialog>
        )}
      </section>
    );
  }

  const segs = rotationSegments(rot);
  const cur = segs[rot.current] ?? null;
  const nxt = segs[rot.current + 1] ?? null;
  const elsewhere = !chapter || chapter.book !== rot.book || chapter.chapter !== rot.chapter;
  const myTurn = cur?.userId === meId;

  return (
    <section aria-label="轮流读经" className={`rounded-2xl p-4 ${myTurn ? 'ring-2 ring-amber-400' : ''} ${dark ? 'bg-white/5' : 'bg-white border border-slate-200'}`}>
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-bold flex-1">轮流读经 · {rot.book} 第 {rot.chapter} 章</h3>
        {cur && <span className={`text-xs ${sub}`}>第 {rot.current + 1} / {segs.length} 段</span>}
      </div>
      {cur ? (
        <>
          <p className="mt-2 text-base font-bold" aria-live="polite">
            {myTurn ? `轮到你读第 ${cur.from}–${cur.to} 节` : `${name(cur.userId)}正在读第 ${cur.from}–${cur.to} 节`}
          </p>
          {nxt && <p className={`text-sm mt-1 ${sub}`}>下一位：{name(nxt.userId)}（第 {nxt.from}–{nxt.to} 节）</p>}
        </>
      ) : (
        <p className="mt-2 text-base font-bold" aria-live="polite">这一章读完了。</p>
      )}
      <div className="flex flex-wrap gap-2 mt-3">
        {elsewhere && <button type="button" className={small} onClick={() => onGoTo(rot.book, rot.chapter)}>去第 {rot.chapter} 章</button>}
        {cur && myTurn && (
          <button type="button" className={primary} disabled={board.busy}
            onClick={async () => say(await board.send({ type: 'done' }))}>读完了</button>
        )}
        {cur && !myTurn && isManager && (
          <button type="button" className={small} disabled={board.busy}
            onClick={async () => say(await board.send({ type: 'done' }))}>替 TA 点读完了</button>
        )}
        {isManager && (
          <button type="button" className={small} onClick={async () => say(await board.send({ type: 'clear' }))}>
            {cur ? '结束轮流读经' : '收起'}
          </button>
        )}
      </div>
    </section>
  );
};

export default ReadingRotation;
