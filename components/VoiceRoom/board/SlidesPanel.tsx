import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { BOARD_LIMITS, splitSections, type SlideVariant, type SlidesBoard } from '../../../services/boardService';
import type { RoomBoard } from './useRoomBoard';

/**
 * 语音房 2.0 · 按顺序翻的看板（V-09 起）：歌词（敬拜）；讲道提纲、话题卡、查经问题卡沿用（V-10 / V-11）。
 *
 * 主持放内容、翻到哪一项，全房屏幕都翻到哪一项（服务器内存同步，不存档）。
 * 没有主持放内容时，听众这里什么都不显示；主持看到「放歌词」之类的入口。
 */

export interface SlidesPreset { title: string; text: string; note?: string }

/**
 * 把一段笔记变成「每项之间空一行」的文本：已经用空行分段的原样保留；
 * 只有一段（像「1. 引言\n2. 经文释义」这样一行一点）就按行拆。
 */
export function notesToSectionsText(text: string): string {
  const t = text.replace(/\r\n?/g, '\n').trim();
  if (/\n\s*\n/.test(t)) return t;
  return t.split('\n').map(x => x.trim()).filter(Boolean).join('\n\n');
}

interface VariantCopy {
  heading: string; start: string; itemName: string; editorHint: string; placeholder: string; legal?: string;
}

export const VARIANT_COPY: Record<SlideVariant, VariantCopy> = {
  lyrics: {
    heading: '歌词', start: '放歌词', itemName: '段',
    editorHint: '每段之间空一行。翻到哪一段，大家的屏幕就显示哪一段。',
    placeholder: '奇异恩典 何等甘甜\n我罪已得赦免\n\n前我失丧 今被寻回\n瞎眼今得看见',
    legal: '请只使用有授权或公版的歌词。',
  },
  outline: {
    heading: '讲道提纲', start: '放提纲', itemName: '点',
    editorHint: '每一点之间空一行。讲到哪一点，大家的屏幕就高亮哪一点。', placeholder: '一、……\n\n二、……',
  },
  topics: {
    heading: '话题卡', start: '放话题卡', itemName: '张',
    editorHint: '每张卡之间空一行。', placeholder: '这周最感恩的一件事\n\n最近读到的一节经文',
  },
  study: {
    heading: '查经问题卡', start: '放问题卡', itemName: '张',
    editorHint: '每张卡之间空一行。建议按「观察 → 解释 → 应用」排。', placeholder: '观察：……\n\n解释：……\n\n应用：……',
  },
  steps: {
    heading: '引导步骤', start: '放引导步骤', itemName: '步',
    editorHint: '每一步之间空一行。', placeholder: '读经\n\n安静',
  },
};

interface Props {
  board: RoomBoard;
  variant: SlideVariant;
  isManager: boolean;
  showToast: (m: string) => void;
  /** 主持可以从这里挑现成的内容（敬拜室 = 推荐诗歌）。 */
  presets?: SlidesPreset[];
  dark?: boolean;
  /** 主持在内容已放上时额外的按钮（查经：安静读 2 分钟）。 */
  managerExtra?: React.ReactNode;
}

const SlidesPanel: React.FC<Props> = ({ board, variant, isManager, showToast, presets = [], dark = true, managerExtra }) => {
  const [editing, setEditing] = useState(false);
  const copy = VARIANT_COPY[variant];
  const b = board.state?.board;
  const mine: SlidesBoard | null = b && b.kind === 'slides' && b.variant === variant ? b : null;
  if (board.status !== 'ready') return null;
  if (!mine && (!isManager || (b && b.kind !== 'slides'))) return null;

  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold disabled:opacity-40 ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const say = (r: { ok: boolean; message?: string }) => { if (!r.ok && r.message) showToast(r.message); };

  return (
    <section aria-label={copy.heading} className={`rounded-2xl p-4 ${dark ? 'bg-white/5' : 'bg-white border border-slate-200'}`}>
      {!mine ? (
        <div className="flex items-center gap-3">
          <p className={`flex-1 text-sm ${sub}`}>{copy.heading}：主持放上去后，全房同步翻{copy.itemName}。</p>
          <button type="button" className={small} onClick={() => setEditing(true)}>{copy.start}</button>
        </div>
      ) : (
        <>
          <div className="flex items-baseline gap-2">
            <h3 className="text-sm font-bold flex-1 min-w-0 truncate">
              {copy.heading}{mine.title ? ` · ${mine.title}` : ''}
            </h3>
            <span className={`text-xs ${sub}`} aria-live="polite">第 {mine.current + 1} / {mine.items.length} {copy.itemName}</span>
          </div>
          {variant === 'outline' ? (
            /* 讲道提纲：整份提纲都列出来，讲到的那一点高亮——听的人知道前后在哪 */
            <ol className="mt-3 space-y-2">
              {mine.items.map((it, i) => {
                const on = i === mine.current;
                const cls = `w-full text-left rounded-xl px-3 py-2 text-base leading-relaxed whitespace-pre-line ${
                  on ? 'bg-amber-400/20 ring-1 ring-amber-300 font-bold' : i < mine.current ? 'opacity-60' : ''}`;
                return (
                  <li key={i} aria-current={on ? 'step' : undefined}>
                    {isManager ? (
                      <button type="button" className={cls} onClick={async () => { if (!on) say(await board.send({ type: 'goto', index: i })); }}>
                        <bdi dir="auto">{it}</bdi>{on && <span className="sr-only">（正在讲）</span>}
                      </button>
                    ) : (
                      <p className={cls}><bdi dir="auto">{it}</bdi>{on && <span className="sr-only">（正在讲）</span>}</p>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-3 text-lg leading-loose whitespace-pre-line font-serif" aria-live="polite">
              <bdi dir="auto">{mine.items[mine.current]}</bdi>
            </p>
          )}
          {variant !== 'outline' && mine.current + 1 < mine.items.length && (
            <p className={`mt-3 text-sm whitespace-pre-line line-clamp-2 ${sub}`}>
              下一{copy.itemName}：<bdi dir="auto">{mine.items[mine.current + 1]}</bdi>
            </p>
          )}
          {isManager && (
            <div className="flex flex-wrap items-center gap-2 mt-4">
              <button type="button" className={small} disabled={board.busy || mine.current === 0} aria-label={`上一${copy.itemName}`}
                onClick={async () => say(await board.send({ type: 'prev' }))}>
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button type="button" className={`${small} flex-1`} disabled={board.busy || mine.current + 1 >= mine.items.length}
                onClick={async () => say(await board.send({ type: 'next' }))}>
                下一{copy.itemName}<ChevronRight size={18} aria-hidden="true" className="inline ml-1" />
              </button>
              {managerExtra}
              <button type="button" className={small} onClick={() => setEditing(true)}>换内容</button>
              <button type="button" className={small} onClick={async () => say(await board.send({ type: 'clear' }))}>收起</button>
            </div>
          )}
        </>
      )}
      {editing && (
        <SlidesEditor variant={variant} presets={presets} dark={dark} initial={mine}
          onClose={() => setEditing(false)}
          onSubmit={async (title, items) => {
            const r = await board.send({ type: 'set', board: { kind: 'slides', variant, title, items } });
            if (r.ok === false) { showToast(r.message); return false; }
            setEditing(false);
            return true;
          }} />
      )}
    </section>
  );
};

/** 主持填内容：标题 + 正文（空行分段）；可以从现成的里挑一个。 */
export const SlidesEditor: React.FC<{
  variant: SlideVariant; presets: SlidesPreset[]; dark: boolean; initial: SlidesBoard | null;
  onClose: () => void; onSubmit: (title: string, items: string[]) => Promise<boolean>;
}> = ({ variant, presets, dark, initial, onClose, onSubmit }) => {
  const copy = VARIANT_COPY[variant];
  const [title, setTitle] = useState(initial?.title ?? '');
  const [text, setText] = useState(initial ? initial.items.join('\n\n') : '');
  const [saving, setSaving] = useState(false);
  const items = splitSections(text);
  const total = items.reduce((n, x) => n + [...x].length, 0);
  const tooLong = items.some(x => [...x].length > BOARD_LIMITS.itemMax) || total > BOARD_LIMITS.totalMax
    || items.length > BOARD_LIMITS.itemsMax || [...title].length > BOARD_LIMITS.titleMax;
  const field = `w-full rounded-2xl px-4 py-3 text-base ${dark ? 'bg-white/10 text-white placeholder-white/50' : 'bg-slate-100 text-slate-900 placeholder-slate-500'}`;
  const sub = dark ? 'text-white/70' : 'text-slate-600';

  return (
    <Dialog title={copy.start} onClose={onClose} placement="sheet" tone={dark ? 'dark' : 'light'}
      footer={(
        <button type="button" disabled={!items.length || tooLong || saving}
          className="w-full min-h-[48px] rounded-2xl bg-blue-600 text-white text-base font-bold disabled:opacity-50"
          onClick={async () => { setSaving(true); if (!(await onSubmit(title.trim(), items))) setSaving(false); }}>
          放上去（{items.length} {copy.itemName}）
        </button>
      )}>
      <div className="flex flex-col gap-3">
        {presets.length > 0 && (
          <div>
            <p className="text-xs font-bold mb-2">从推荐里选</p>
            <div className="flex flex-wrap gap-2">
              {presets.map(p => (
                <button key={p.title} type="button"
                  className={`min-h-[44px] px-3 rounded-full text-sm ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`}
                  onClick={() => { setTitle(p.title.slice(0, BOARD_LIMITS.titleMax)); setText(p.text); }}>
                  {p.title}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="text-xs font-bold" htmlFor="slides-title">标题（可不填）</label>
        <input id="slides-title" value={title} onChange={e => setTitle(e.target.value)} className={`${field} min-h-[48px]`} />
        <label className="text-xs font-bold" htmlFor="slides-text">内容</label>
        <textarea id="slides-text" value={text} onChange={e => setText(e.target.value)} rows={8}
          placeholder={copy.placeholder} className={field} />
        <p className={`text-xs ${sub}`}>{copy.editorHint}</p>
        {copy.legal && <p className={`text-xs ${sub}`}>{copy.legal}</p>}
        {tooLong && <p role="alert" className="text-xs text-rose-400">内容太长：每{copy.itemName}最多 {BOARD_LIMITS.itemMax} 字，一共最多 {BOARD_LIMITS.totalMax} 字、{BOARD_LIMITS.itemsMax} {copy.itemName}。</p>}
      </div>
    </Dialog>
  );
};

export default SlidesPanel;
