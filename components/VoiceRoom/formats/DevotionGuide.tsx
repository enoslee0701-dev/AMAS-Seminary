import React, { useState } from 'react';
import { Sunrise, X } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import type { RoomBoard } from '../board/useRoomBoard';
import type { RoomStage } from '../stage/useRoomStage';
import { runStage } from '../stage/stageActions';
import { formatClock, timerPhase, useNow } from '../stage/TimerBadge';
import {
  CUSTOM_LABEL_MAX, CUSTOM_STEPS_DEFAULT, CUSTOM_STEPS_MAX, CUSTOM_STEP_MINUTES, DEVOTION_TEMPLATES,
  buildCustomGuide, buildGuide, isSilentStep, stepLabel, type CustomStep, type GuideTemplate,
} from './templates';

/**
 * 灵修引导（V-11）。设计文档 §5.7：晨更 / 默想读经（Lectio Divina）/ 省察祷告。
 *
 * 步骤放在房间看板上（variant = steps，每步带秒数），全房同一步；
 * 主持「开始这一步」= 翻到这一步 + 开一个以步骤命名的共同计时；安静的步骤（名称以「安静」开头）同时全员闭麦。
 * 到点只轻提示（StageSection 的共同计时提示），不自动进入下一步——节奏由主持掌握。
 * V-15：主持也可以「自己写」步骤（名称 + 分钟，最多 12 步）。
 */

interface Props {
  board: RoomBoard;
  stage: RoomStage;
  showToast: (m: string) => void;
  dark?: boolean;
}

export async function startStep(stage: RoomStage, board: RoomBoard, index: number, label: string, seconds: number,
  toast: (m: string) => void): Promise<boolean> {
  const cur = board.state?.board;
  if (cur?.kind === 'slides' && cur.current !== index) {
    const r = await board.send({ type: 'goto', index });
    if (r.ok === false) { toast(r.message); return false; }
  }
  if (isSilentStep(label) && !(await runStage(stage, { type: 'mute_all' }, toast))) return false;
  if (seconds > 0) return runStage(stage, { type: 'start_timer', label, seconds }, toast);
  return runStage(stage, { type: 'stop_timer' }, toast);
}

const DevotionGuide: React.FC<Props> = ({ board, stage, showToast, dark = true }) => {
  const [setup, setSetup] = useState(false);
  const [tpl, setTpl] = useState<GuideTemplate>(DEVOTION_TEMPLATES[0]!);
  const [custom, setCustom] = useState(false);
  const [customTitle, setCustomTitle] = useState('灵修');
  const [steps, setSteps] = useState<CustomStep[]>(CUSTOM_STEPS_DEFAULT);
  const [passage, setPassage] = useState('');
  const isManager = Boolean(stage.view?.me.isManager);
  const timer = stage.view?.stage.timer ?? null;
  const b = board.state?.board;
  const guide = b?.kind === 'slides' && b.variant === 'steps' ? b : null;
  const now = useNow(Boolean(guide && timer));
  if (board.status !== 'ready' || (!guide && (!isManager || b))) return null;

  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold disabled:opacity-40 ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const primary = 'min-h-[44px] px-4 rounded-full text-sm font-bold bg-blue-600 text-white disabled:opacity-50';
  const box = `rounded-2xl p-4 ${dark ? 'bg-white/5' : 'bg-white border border-slate-200'}`;

  if (!guide) {
    return (
      <section aria-label="灵修引导" className={box}>
        <div className="flex items-center gap-3">
          <Sunrise size={18} aria-hidden="true" />
          <p className={`flex-1 text-sm ${sub}`}>灵修引导：按步骤一起读经、安静、祷告，每一步全房一起计时。</p>
          <button type="button" className={small} onClick={() => setSetup(true)}>开始灵修引导</button>
        </div>
        {setup && (
          <Dialog title="开始灵修引导" onClose={() => setSetup(false)} placement="sheet" tone={dark ? 'dark' : 'light'}
            footer={(
              <button type="button" disabled={board.busy || (custom && !buildCustomGuide(steps))} className={`${primary} w-full min-h-[48px]`} onClick={async () => {
                const g = custom ? buildCustomGuide(steps) : buildGuide(tpl, passage);
                if (!g) return;
                const title = custom ? (customTitle.trim() || '灵修') : tpl.title;
                const r = await board.send({ type: 'set', board: { kind: 'slides', variant: 'steps', title, items: g.items, seconds: g.seconds } });
                if (r.ok === false) { showToast(r.message); return; }
                setSetup(false);
                await startStep(stage, board, 0, stepLabel(g.items[0]!), g.seconds[0]!, showToast);
              }}>开始第一步</button>
            )}>
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2" role="group" aria-label="灵修方式">
                {DEVOTION_TEMPLATES.map(t => {
                  const on = !custom && tpl.key === t.key;
                  return (
                    <button key={t.key} type="button" aria-pressed={on}
                      className={`min-h-[44px] px-4 rounded-full text-sm font-bold border ${on ? 'bg-blue-600 border-blue-600 text-white' : dark ? 'border-white/20 text-white' : 'border-slate-300 text-slate-900'}`}
                      onClick={() => { setTpl(t); setCustom(false); }}>{t.title}</button>
                  );
                })}
                <button type="button" aria-pressed={custom}
                  className={`min-h-[44px] px-4 rounded-full text-sm font-bold border ${custom ? 'bg-blue-600 border-blue-600 text-white' : dark ? 'border-white/20 text-white' : 'border-slate-300 text-slate-900'}`}
                  onClick={() => setCustom(true)}>自己写</button>
              </div>
              {custom ? (
                <div className="flex flex-col gap-2">
                  <label htmlFor="devotion-title" className="text-xs font-bold">名称</label>
                  <input id="devotion-title" value={customTitle} maxLength={40} onChange={e => setCustomTitle(e.target.value)}
                    className={`w-full min-h-[44px] rounded-xl px-3 text-base ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`} />
                  <p className={`text-xs ${sub}`}>每一步写个名称、选几分钟（0 = 不计时）。名称以「安静」开头的步骤，开始时全员闭麦。</p>
                  <ol className="flex flex-col gap-2" aria-label="自己写的步骤">
                    {steps.map((st, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className="text-xs w-5 shrink-0">{i + 1}.</span>
                        <input aria-label={`第 ${i + 1} 步名称`} value={st.label} maxLength={CUSTOM_LABEL_MAX}
                          onChange={e => setSteps(prev => prev.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                          className={`flex-1 min-w-0 min-h-[44px] rounded-xl px-3 text-base ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`} />
                        <select aria-label={`第 ${i + 1} 步几分钟`} value={st.minutes}
                          onChange={e => setSteps(prev => prev.map((x, j) => (j === i ? { ...x, minutes: Number(e.target.value) } : x)))}
                          className={`min-h-[44px] rounded-xl px-2 text-base ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`}>
                          {CUSTOM_STEP_MINUTES.map(m => <option key={m} value={m}>{m} 分钟</option>)}
                        </select>
                        <button type="button" aria-label={`删掉第 ${i + 1} 步`} disabled={steps.length <= 1}
                          onClick={() => setSteps(prev => prev.filter((_, j) => j !== i))}
                          className="w-11 h-11 flex items-center justify-center rounded-full disabled:opacity-30">
                          <X size={16} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ol>
                  <button type="button" className={small} disabled={steps.length >= CUSTOM_STEPS_MAX}
                    onClick={() => setSteps(prev => [...prev, { label: '', minutes: 3 }])}>加一步</button>
                </div>
              ) : (
                <ol className={`text-sm space-y-1 ${sub}`}>
                  {tpl.steps.map((s, i) => <li key={i}>{i + 1}. {s.label}（{Math.round(s.seconds / 60)} 分钟）</li>)}
                </ol>
              )}
              {!custom && tpl.needsPassage && (
                <>
                  <label htmlFor="devotion-passage" className="text-xs font-bold">今天的经文（可不填，填了会显示在读经那几步）</label>
                  <textarea id="devotion-passage" rows={4} value={passage} onChange={e => setPassage(e.target.value)}
                    className={`w-full rounded-2xl px-4 py-3 text-base ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`} />
                </>
              )}
            </div>
          </Dialog>
        )}
      </section>
    );
  }

  const label = stepLabel(guide.items[guide.current] ?? '');
  const hint = (guide.items[guide.current] ?? '').split('\n').slice(1).join('\n');
  const running = timer && !timer.userId && timer.label === label ? timerPhase(timer, '', now, stage.skewMs) : null;
  const last = guide.current + 1 >= guide.items.length;

  return (
    <section aria-label="灵修引导" className={box}>
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-bold flex-1">{guide.title || '灵修引导'}</h3>
        <span className={`text-xs ${sub}`}>第 {guide.current + 1} / {guide.items.length} 步</span>
      </div>
      <ol className="flex flex-wrap gap-1.5 mt-2" aria-label="步骤">
        {guide.items.map((it, i) => (
          <li key={i} aria-current={i === guide.current ? 'step' : undefined}
            className={`px-2 py-0.5 rounded-full text-xs ${i === guide.current ? 'bg-amber-400 text-slate-900 font-bold' : i < guide.current ? 'opacity-50' : dark ? 'bg-white/10' : 'bg-slate-100'}`}>
            {stepLabel(it)}
          </li>
        ))}
      </ol>
      <div className="flex items-baseline gap-2 mt-3">
        <p className="text-lg font-bold flex-1">{label}</p>
        {running && (
          <span role="timer" className="text-lg font-bold tabular-nums">{running.over ? '时间到了' : formatClock(running.left)}</span>
        )}
      </div>
      {hint && <p className="mt-1 text-base leading-relaxed whitespace-pre-line font-serif"><bdi dir="auto">{hint}</bdi></p>}
      {isSilentStep(label) && <p className={`mt-2 text-xs ${sub}`}>这一步大家都闭麦，安静默想。</p>}
      {isManager && (
        <div className="flex flex-wrap gap-2 mt-4">
          {!running && (
            <button type="button" className={small} disabled={board.busy}
              onClick={() => { void startStep(stage, board, guide.current, label, guide.seconds[guide.current] ?? 0, showToast); }}>
              开始这一步
            </button>
          )}
          {!last && (
            <button type="button" className={primary} disabled={board.busy} onClick={() => {
              const i = guide.current + 1;
              void startStep(stage, board, i, stepLabel(guide.items[i]!), guide.seconds[i] ?? 0, showToast);
            }}>下一步</button>
          )}
          <button type="button" className={small} onClick={async () => {
            const r = await board.send({ type: 'clear' });
            if (r.ok === false) { showToast(r.message); return; }
            if (running) await runStage(stage, { type: 'stop_timer' }, showToast);
          }}>{last ? '结束灵修' : '结束'}</button>
        </div>
      )}
    </section>
  );
};

export default DevotionGuide;
