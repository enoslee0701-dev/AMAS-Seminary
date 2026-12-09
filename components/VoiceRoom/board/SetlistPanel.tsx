import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ListMusic } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { BOARD_LIMITS, splitSections } from '../../../services/boardService';
import type { RoomBoard } from './useRoomBoard';
import type { SlidesPreset } from './SlidesPanel';

/**
 * 敬拜室 · 本场歌单（V-16）。设计文档 §5.2 P1：主持建立、排序、当前首。
 *
 * 与歌词看板并存（换歌词不影响歌单）。全房看到唱到第几首、下一首是什么；
 * 主持可以点哪首就标哪首「正在唱」、上下移动、改歌单、清空；
 * 「推荐诗歌」里有这首的歌词时，主持可以一键把歌词放上去（还是那套同步翻段）。
 */

/** 一行一首；去空白、去空行、截到上限。 */
export function parseSetlistText(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n').map(t => [...t.trim()].slice(0, BOARD_LIMITS.songTitleMax).join(''))
    .filter(Boolean).slice(0, BOARD_LIMITS.setlistMax);
}

interface Props {
  board: RoomBoard;
  isManager: boolean;
  showToast: (m: string) => void;
  /** 「推荐诗歌」里带歌词的（只有主持需要）。 */
  presets?: SlidesPreset[];
  dark?: boolean;
}

const SetlistPanel: React.FC<Props> = ({ board, isManager, showToast, presets = [], dark = true }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const sl = board.state?.setlist ?? null;
  if (board.status !== 'ready' || (!sl && !isManager)) return null;

  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold disabled:opacity-40 ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const primary = 'min-h-[44px] px-4 rounded-full text-sm font-bold bg-blue-600 text-white disabled:opacity-50';
  const box = `rounded-2xl p-4 ${dark ? 'bg-white/5' : 'bg-white border border-slate-200'}`;
  const send = async (cmd: Parameters<RoomBoard['send']>[0]) => {
    const r = await board.send(cmd);
    if (r.ok === false) showToast(r.message);
    return r.ok;
  };
  const openEditor = () => { setDraft(sl ? sl.songs.join('\n') : ''); setEditing(true); };
  const songs = parseSetlistText(draft);
  const lyricsFor = (title: string) => presets.find(p => p.title === title);
  const move = (i: number, d: -1 | 1) => {
    if (!sl) return;
    const next = [...sl.songs];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    void send({ type: 'setlist_set', songs: next });
  };

  const editor = editing && (
    <Dialog title="本场歌单" onClose={() => setEditing(false)} placement="sheet" tone={dark ? 'dark' : 'light'}
      footer={(
        <button type="button" disabled={!songs.length || board.busy} className={`${primary} w-full min-h-[48px]`}
          onClick={async () => { if (await send({ type: 'setlist_set', songs })) setEditing(false); }}>
          保存歌单（{songs.length} 首）
        </button>
      )}>
      <div className="flex flex-col gap-3">
        <label htmlFor="setlist-text" className="text-xs font-bold">一行一首，按唱的顺序（最多 {BOARD_LIMITS.setlistMax} 首）</label>
        <textarea id="setlist-text" rows={8} value={draft} onChange={e => setDraft(e.target.value)}
          className={`w-full rounded-2xl px-4 py-3 text-base ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`} />
        {presets.length > 0 && (
          <>
            <p className="text-xs font-bold">从「推荐诗歌」加</p>
            <div className="flex flex-wrap gap-2">
              {presets.map(p => (
                <button key={p.title} type="button" className={small}
                  onClick={() => setDraft(d => (d.trim() ? `${d.replace(/\s+$/, '')}\n${p.title}` : p.title))}>
                  + {p.title}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );

  if (!sl) {
    return (
      <section aria-label="本场歌单" className={box}>
        <div className="flex items-center gap-3">
          <ListMusic size={18} aria-hidden="true" />
          <p className={`flex-1 text-sm ${sub}`}>本场歌单：排好今天唱哪几首，全房都看得到唱到哪一首。</p>
          <button type="button" className={small} onClick={openEditor}>排歌单</button>
        </div>
        {editor}
      </section>
    );
  }

  const cur = sl.current;
  const nowTitle = cur >= 0 ? sl.songs[cur] : undefined;
  const nextTitle = sl.songs[cur + 1];
  const lyrics = nowTitle ? lyricsFor(nowTitle) : undefined;

  return (
    <section aria-label="本场歌单" className={box}>
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-bold flex-1">本场歌单</h3>
        <span className={`text-xs ${sub}`}>{cur >= 0 ? `第 ${cur + 1} / ${sl.songs.length} 首` : `共 ${sl.songs.length} 首 · 还没开始`}</span>
      </div>
      {nowTitle && <p className="mt-2 text-base font-bold" aria-live="polite">正在唱：<bdi dir="auto">{nowTitle}</bdi></p>}
      {nextTitle && <p className={`text-sm mt-1 ${sub}`}>下一首：<bdi dir="auto">{nextTitle}</bdi></p>}
      <ol className="mt-2 flex flex-col gap-1">
        {sl.songs.map((t, i) => (
          <li key={`${i}-${t}`} aria-current={i === cur ? 'true' : undefined}
            className={`flex items-center gap-2 rounded-xl px-2 ${i === cur ? 'bg-amber-400/20' : ''}`}>
            {isManager ? (
              <button type="button" className={`flex-1 min-h-[44px] text-left text-sm ${i === cur ? 'font-bold' : i < cur ? 'opacity-60' : ''}`}
                onClick={() => { if (i !== cur) void send({ type: 'setlist_goto', index: i }); }}>
                {i + 1}. <bdi dir="auto">{t}</bdi>{i === cur ? '（正在唱）' : ''}
              </button>
            ) : (
              <span className={`flex-1 py-2 text-sm ${i === cur ? 'font-bold' : i < cur ? 'opacity-60' : ''}`}>
                {i + 1}. <bdi dir="auto">{t}</bdi>{i === cur ? '（正在唱）' : ''}
              </span>
            )}
            {isManager && (
              <>
                <button type="button" aria-label={`把「${t}」往前移`} disabled={i === 0 || board.busy} onClick={() => move(i, -1)}
                  className="w-11 h-11 flex items-center justify-center rounded-full disabled:opacity-30">
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button type="button" aria-label={`把「${t}」往后移`} disabled={i === sl.songs.length - 1 || board.busy} onClick={() => move(i, 1)}
                  className="w-11 h-11 flex items-center justify-center rounded-full disabled:opacity-30">
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
              </>
            )}
          </li>
        ))}
      </ol>
      {isManager && (
        <div className="flex flex-wrap gap-2 mt-3">
          {cur + 1 < sl.songs.length && (
            <button type="button" className={primary} disabled={board.busy}
              onClick={() => { void send({ type: 'setlist_goto', index: cur + 1 }); }}>{cur < 0 ? '开始第一首' : '下一首'}</button>
          )}
          {lyrics && (
            <button type="button" className={small} disabled={board.busy}
              onClick={() => { void send({ type: 'set', board: { kind: 'slides', variant: 'lyrics', title: lyrics.title, items: splitSections(lyrics.text) } }); }}>
              放这首的歌词
            </button>
          )}
          <button type="button" className={small} onClick={openEditor}>改歌单</button>
          <button type="button" className={small} onClick={() => { void send({ type: 'setlist_clear' }); }}>清空</button>
        </div>
      )}
      {editor}
    </section>
  );
};

export default SetlistPanel;
