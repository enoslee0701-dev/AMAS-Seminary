import React, { useState, useEffect, useMemo, useRef } from 'react';
import Dialog from '../../ui/Dialog';
import { Toast } from '../../ui/Toast';
import { LESSONS, GLOSSARY, LEVELS, TRADITIONS } from '../constants';
import type { PTStep, PTJournalEntry } from '../types';
import { Lock, X, Heart, Lightbulb, BookOpen, Target, Check, Brain, Activity, Layers, HandHeart, Compass, ChevronRight, ChevronLeft } from 'lucide-react';
import { DEEP_DIVES, getRelatedLessons } from '../helpers';
import { usePT } from '../ptContext';
import DeepDiveBlock from './DeepDiveBlock';

const LessonView: React.FC<{ lessonId: string }> = ({ lessonId }) => {
  const { state, setState, setRoute, completeLesson } = usePT();
  const lesson = LESSONS.find(l => l.id === lessonId);
  const [stepIdx, setStepIdx] = useState(0);
  /** 每道有对错的题，第一次作答对不对。回头重选不改分。 */
  const firstTry = useRef<Map<number, boolean>>(new Map());
  const grade = (correct: boolean) => { if (!firstTry.current.has(stepIdx)) firstTry.current.set(stepIdx, correct); };
  const [favToast, setFavToast] = useState<string | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  // Display order for quiz options, reshuffled per step — otherwise the
  // correct answer sits at the same position on every retake.
  const [quizOrder, setQuizOrder] = useState<number[]>([]);
  useEffect(() => {
    const s = lesson?.steps?.[stepIdx];
    if (s && (s.type === 'quiz_single' || s.type === 'quiz_life')) {
      const order = s.options.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      setQuizOrder(order);
    } else {
      setQuizOrder([]);
    }
  }, [lessonId, stepIdx]);
  const [reflectionInput, setReflectionInput] = useState('');
  const [matched, setMatched] = useState<Set<number>>(new Set());
  const [selLeft, setSelLeft] = useState<number | null>(null);
  const [selRight, setSelRight] = useState<number | null>(null);
  const [wrongPair, setWrongPair] = useState<{ left: number; right: number } | null>(null);
  const [activeGlossaryTerm, setActiveGlossaryTerm] = useState<string | null>(null);
  const [vfFilled, setVfFilled] = useState<Array<number | null>>([]);
  const [vfRevealed, setVfRevealed] = useState(false);
  const [gospelText, setGospelText] = useState('');
  const [gospelSubmitted, setGospelSubmitted] = useState(false);
  const [gospelStartedAt, setGospelStartedAt] = useState<number | null>(null);
  const [gospelTick, setGospelTick] = useState(0);
  const [orderPicks, setOrderPicks] = useState<number[]>([]);
  const [orderRevealed, setOrderRevealed] = useState(false);

  // Build a regex matching any glossary term (sorted longest first so longer terms win)
  const termRegex = useMemo(() => {
    const terms = Object.keys(GLOSSARY).sort((a, b) => b.length - a.length);
    if (terms.length === 0) return null;
    return new RegExp(`(${terms.join('|')})`, 'g');
  }, []);

  // Wrap glossary terms in tappable spans
  const linkifyTerms = (text: string): React.ReactNode => {
    if (!termRegex || !text) return text;
    const parts = text.split(termRegex);
    return parts.map((part, i) => {
      if (GLOSSARY[part]) {
        return (
          <span
            key={i}
            role="button"
            onClick={(e) => { e.stopPropagation(); setActiveGlossaryTerm(part); }}
            className="font-bold cursor-pointer"
            style={{ color: 'rgb(var(--fg-navy-900))', textDecoration: 'underline', textDecorationStyle: 'dotted', textUnderlineOffset: 3 }}
          >{part}</span>
        );
      }
      return <React.Fragment key={i}>{part}</React.Fragment>;
    });
  };

  const matchStep = lesson?.steps?.[stepIdx]?.type === 'match' ? lesson.steps[stepIdx] as Extract<PTStep, { type: 'match' }> : null;
  const rightOrder = useMemo(() => {
    if (!matchStep) return [];
    const n = matchStep.pairs.length;
    const arr = Array.from({ length: n }, (_, i) => i);
    let seed = (lessonId.length * 31 + stepIdx) >>> 0;
    const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    if (arr.every((v, i) => v === i) && n > 1) [arr[0], arr[1]] = [arr[1], arr[0]];
    return arr;
  }, [matchStep, stepIdx, lessonId]);

  // Verse fill: build deterministic shuffled word bank from blanks + distractors
  const verseStep = lesson?.steps?.[stepIdx]?.type === 'verse_fill' ? lesson.steps[stepIdx] as Extract<PTStep, { type: 'verse_fill' }> : null;
  const wordBank = useMemo(() => {
    if (!verseStep) return [] as string[];
    const arr = [...verseStep.blanks, ...(verseStep.distractors || [])];
    let seed = (lessonId.length * 47 + stepIdx * 13) >>> 0;
    const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }, [verseStep, stepIdx, lessonId]);

  // Initialize verse-fill state when entering a verse_fill step
  useEffect(() => {
    if (verseStep) {
      setVfFilled(new Array(verseStep.blanks.length).fill(null));
      setVfRevealed(false);
    }
  }, [stepIdx, verseStep]);

  // Gospel-express step
  const gospelStep = lesson?.steps?.[stepIdx]?.type === 'gospel_express' ? lesson.steps[stepIdx] as Extract<PTStep, { type: 'gospel_express' }> : null;

  // Init gospel state on entering a gospel_express step (load last attempt as default)
  useEffect(() => {
    if (gospelStep) {
      setGospelText(state.lastGospelExpression?.text || '');
      setGospelSubmitted(!!state.lastGospelExpression);
      setGospelStartedAt(null);
    }
  }, [stepIdx, gospelStep]);

  // Gospel timer tick
  useEffect(() => {
    if (!gospelStep || gospelStartedAt === null || gospelSubmitted) return;
    const id = setInterval(() => setGospelTick(t => t + 1), 500);
    return () => clearInterval(id);
  }, [gospelStep, gospelStartedAt, gospelSubmitted]);

  // Order sequence step
  const orderStep = lesson?.steps?.[stepIdx]?.type === 'order_seq' ? lesson.steps[stepIdx] as Extract<PTStep, { type: 'order_seq' }> : null;
  const orderBank = useMemo(() => {
    if (!orderStep) return [] as number[];
    const arr = Array.from({ length: orderStep.items.length }, (_, i) => i);
    let seed = (lessonId.length * 53 + stepIdx * 17) >>> 0;
    const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    // ensure shuffled (avoid identity)
    if (arr.every((v, i) => v === i) && arr.length > 1) [arr[0], arr[arr.length - 1]] = [arr[arr.length - 1], arr[0]];
    return arr;
  }, [orderStep, stepIdx, lessonId]);

  // Init order state on step change
  useEffect(() => {
    if (orderStep) {
      setOrderPicks([]);
      setOrderRevealed(false);
    }
  }, [stepIdx, orderStep]);

  useEffect(() => {
    if (selLeft === null || selRight === null || !matchStep) return;
    const right = rightOrder[selRight];
    if (right === selLeft) {
      const next = new Set(matched); next.add(selLeft); setMatched(next);
      setSelLeft(null); setSelRight(null);
    } else {
      setWrongPair({ left: selLeft, right: selRight });
      const tid = setTimeout(() => { setWrongPair(null); setSelLeft(null); setSelRight(null); }, 700);
      return () => clearTimeout(tid);
    }
  }, [selLeft, selRight]);

  if (!lesson || !lesson.steps) {
    return (
      <div className="fixed inset-0 z-[80] bg-white flex flex-col items-center justify-center p-6 text-center">
        <Lock size={32} className="text-slate-300 mb-3" />
        <p className="text-sm font-bold text-slate-600">该课程敬请期待</p>
        <button onClick={() => setRoute({ name: 'home' })} className="mt-6 px-6 py-2.5 bg-navy-900 text-white rounded-xl font-bold text-sm">返回</button>
      </div>
    );
  }
  const total = lesson.steps.length;
  const step = lesson.steps[stepIdx];
  const stepLabels: Record<PTStep['type'], string> = { truth: '看一句', scripture: '读一节', quiz_single: '选一选', quiz_life: '生活选择', match: '配一配', verse_fill: '填一填', gospel_express: '讲一讲', order_seq: '排一排', reflect: '想一想', prayer: '祷一祷' };
  const isQuiz = step.type === 'quiz_single' || step.type === 'quiz_life';
  const isMatch = step.type === 'match';
  const isVerse = step.type === 'verse_fill';
  const isGospel = step.type === 'gospel_express';
  const isOrder = step.type === 'order_seq';
  const matchDone = matchStep ? matched.size === matchStep.pairs.length : false;
  const verseAllFilled = verseStep ? vfFilled.length === verseStep.blanks.length && vfFilled.every(v => v !== null) : false;
  const orderAllPlaced = orderStep ? orderPicks.length === orderStep.items.length : false;
  const canAdvance = isQuiz ? revealed : isMatch ? matchDone : isVerse ? vfRevealed : isGospel ? gospelSubmitted : isOrder ? orderRevealed : true;

  const handleNext = () => {
    // Persist reflection to journal if applicable
    if (step.type === 'reflect' && reflectionInput.trim() && lesson) {
      const lvl = lesson.levelId ? LEVELS.find(l => l.id === lesson.levelId) : null;
      const trad = lesson.traditionId ? TRADITIONS.find(t => t.id === lesson.traditionId) : null;
      const context = lvl ? `${lvl.id} · ${lvl.title}` : trad ? trad.name : '';
      const entry: PTJournalEntry = {
        id: `j_${Date.now()}`,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        context,
        prompt: step.prompt,
        text: reflectionInput.trim(),
        savedAt: new Date().toISOString(),
      };
      setState(s => ({ ...s, journal: [entry, ...s.journal] }));
    }
    if (stepIdx + 1 >= total) {
      const graded = [...firstTry.current.values()];
      completeLesson(lessonId, { correct: graded.filter(Boolean).length, total: graded.length });
    }
    else {
      setStepIdx(stepIdx + 1);
      setSelectedOption(null); setRevealed(false); setReflectionInput('');
      setMatched(new Set()); setSelLeft(null); setSelRight(null); setWrongPair(null);
      setVfFilled([]); setVfRevealed(false);
      setGospelText(''); setGospelSubmitted(false); setGospelStartedAt(null);
      setOrderPicks([]); setOrderRevealed(false);
    }
  };

  const isFav = state.favorites.includes(lessonId);
  const toggleFav = () => {
    const next = isFav ? state.favorites.filter(id => id !== lessonId) : [...state.favorites, lessonId];
    setState(s => ({ ...s, favorites: next }));
    setFavToast(isFav ? '已取消收藏' : '已加入收藏');
    setTimeout(() => setFavToast(null), 1500);
  };
  return (
    <div className="fixed inset-0 z-[80] bg-slate-50 flex flex-col animate-fade-in">
      <div className="bg-white border-b border-slate-100 px-4 flex items-center" style={{ paddingTop: 'var(--safe-top)', height: 'calc(var(--safe-top) + 56px)' }}>
        <button aria-label="关闭" onClick={() => setRoute({ name: 'home' })} className="tap p-1 -ml-1 rounded-full text-slate-500"><X size={22} /></button>
        <div className="flex-1 mx-3">
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all" style={{ background: 'rgb(var(--fg-navy-900))', width: `${((stepIdx + 1) / total) * 100}%` }} />
          </div>
        </div>
        <button onClick={toggleFav} className="tap p-2 rounded-full active:scale-90 transition" aria-label={isFav ? '取消收藏' : '收藏此关'}>
          <Heart size={18} className={isFav ? 'text-rose-700' : 'text-slate-300'} fill={isFav ? 'currentColor' : 'none'} />
        </button>
        <span className="text-[12px] font-black text-slate-500 tracking-widest ml-1">{stepIdx + 1}/{total}</span>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-6 scrollbar-hide">
        <p className="text-[12px] font-black tracking-widest text-slate-500 uppercase mb-2">{lesson.title} · {stepLabels[step.type]}</p>

        {step.type === 'truth' && (
          <div className="animate-fade-in">
            <div className="flex items-center mb-3"><Lightbulb size={18} className="mr-2 text-amber-700" /><p className="text-[12px] font-black tracking-widest text-amber-700 uppercase">看一句 · 今日核心真理</p></div>
            <p className="text-[18px] text-slate-800 leading-relaxed font-semibold">{linkifyTerms(step.body)}</p>
          </div>
        )}
        {step.type === 'scripture' && (
          <div className="animate-fade-in">
            <div className="flex items-center mb-3"><BookOpen size={18} className="mr-2 text-navy-900" /><p className="text-[12px] font-black tracking-widest text-navy-900 uppercase">读一节 · 圣经经文</p></div>
            <div className="rounded-2xl p-5" style={{ background: 'rgb(var(--bg-gold-50))', border: '1px solid rgb(var(--bd-orange-200))' }}>
              <p className="text-[16px] text-slate-800 leading-relaxed italic">「{step.text}」</p>
              <p className="text-[12px] font-black text-gold-800 mt-3 tracking-wider">— {step.reference}</p>
            </div>
          </div>
        )}
        {(step.type === 'quiz_single' || step.type === 'quiz_life') && (
          <div className="animate-fade-in">
            <div className="flex items-center mb-3"><Target size={18} className="mr-2 text-emerald-700" /><p className="text-[12px] font-black tracking-widest text-emerald-700 uppercase">{step.type === 'quiz_life' ? '想一想真实处境' : '选一选'}</p></div>
            {step.type === 'quiz_life' && (
              <div className="rounded-2xl bg-white border border-slate-100 p-4 mb-3">
                <p className="text-[12px] font-black text-slate-500 uppercase tracking-widest mb-1">场景</p>
                <p className="text-[14px] text-slate-700 leading-relaxed">{linkifyTerms(step.scenario)}</p>
              </div>
            )}
            <h2 className="text-[18px] font-bold text-slate-900 leading-snug mb-4">{step.question}</h2>
            <div className="space-y-2.5">
              {(quizOrder.length === step.options.length ? quizOrder : step.options.map((_, i) => i)).map((i) => {
                const opt = step.options[i];
                const isCorrect = i === step.correctIndex;
                const isSelected = selectedOption === i;
                let bg = 'rgb(var(--bg-white))', borderColor = 'rgb(var(--bd-slate-200))', textColor = 'rgb(var(--fg-slate-800))';
                if (revealed) {
                  if (isCorrect) { bg = 'rgb(var(--bg-emerald-100))'; borderColor = 'rgb(var(--bd-emerald-500))'; textColor = 'rgb(var(--fg-emerald-800))'; }
                  else if (isSelected) { bg = 'rgb(var(--bg-red-100))'; borderColor = 'rgb(var(--bd-red-500))'; textColor = 'rgb(var(--fg-red-800))'; }
                } else if (isSelected) { bg = 'rgb(var(--bg-blue-100))'; borderColor = 'rgb(var(--bd-navy-900))'; textColor = 'rgb(var(--fg-navy-900))'; }
                return (
                  <button key={i} onClick={() => { if (!revealed) setSelectedOption(i); }} disabled={revealed} className="w-full text-left p-3.5 rounded-2xl border-2 text-[14px] font-bold transition flex items-center justify-between active:scale-[0.99]" style={{ background: bg, borderColor, color: textColor }}>
                    <span className="flex-1">{opt}</span>
                    {revealed && isCorrect && <Check size={16} className="text-emerald-700 ml-2 flex-shrink-0" strokeWidth={3} />}
                    {revealed && isSelected && !isCorrect && <X size={16} className="text-rose-700 ml-2 flex-shrink-0" strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
            {revealed && (
              <div className="mt-4 rounded-2xl p-4 animate-fade-in" style={{ background: selectedOption === step.correctIndex ? 'rgb(var(--bg-emerald-50))' : 'rgb(var(--bg-amber-50))', border: `1px solid ${selectedOption === step.correctIndex ? 'rgb(var(--bd-emerald-200))' : 'rgb(var(--bd-amber-300))'}` }}>
                <p className="text-[12px] font-black uppercase tracking-widest mb-1" style={{ color: selectedOption === step.correctIndex ? 'rgb(var(--fg-emerald-800))' : 'rgb(var(--fg-amber-800))' }}>{selectedOption === step.correctIndex ? '回答正确' : '正确答案解析'}</p>
                <p className="text-[14px] leading-relaxed" style={{ color: selectedOption === step.correctIndex ? 'rgb(var(--fg-emerald-900))' : 'rgb(var(--fg-amber-900))' }}>{linkifyTerms(step.explanation)}</p>
              </div>
            )}
          </div>
        )}
        {step.type === 'match' && matchStep && (
          <div className="animate-fade-in">
            <div className="flex items-center mb-3"><Brain size={18} className="mr-2 text-purple-600" /><p className="text-[12px] font-black tracking-widest text-purple-600 uppercase">配一配 · 术语挑战</p></div>
            <h2 className="text-[16px] font-bold text-slate-900 leading-snug mb-4">{matchStep.question}</h2>
            <div className="grid grid-cols-2" style={{ gap: 8 }}>
              <div className="space-y-2">
                {matchStep.pairs.map((pair, i) => {
                  const isMatched = matched.has(i); const isSel = selLeft === i; const isWrong = wrongPair?.left === i;
                  let bg = 'rgb(var(--bg-white))', borderColor = 'rgb(var(--bd-slate-200))', textColor = 'rgb(var(--fg-slate-800))';
                  if (isMatched) { bg = 'rgb(var(--bg-emerald-100))'; borderColor = 'rgb(var(--bd-emerald-500))'; textColor = 'rgb(var(--fg-emerald-800))'; }
                  else if (isWrong) { bg = 'rgb(var(--bg-red-100))'; borderColor = 'rgb(var(--bd-red-500))'; textColor = 'rgb(var(--fg-red-800))'; }
                  else if (isSel) { bg = 'rgb(var(--bg-plum-200))'; borderColor = 'rgb(var(--bd-violet-600))'; textColor = 'rgb(var(--fg-plum-900))'; }
                  return <button key={i} onClick={() => { if (!isMatched) setSelLeft(i); }} disabled={isMatched} className="w-full text-center p-3 rounded-xl border-2 text-[14px] font-bold transition active:scale-[0.99]" style={{ background: bg, borderColor, color: textColor, minHeight: 48 }}>{pair.left}</button>;
                })}
              </div>
              <div className="space-y-2">
                {rightOrder.map((origIdx, displayIdx) => {
                  const isMatched = matched.has(origIdx); const isSel = selRight === displayIdx; const isWrong = wrongPair?.right === displayIdx;
                  let bg = 'rgb(var(--bg-white))', borderColor = 'rgb(var(--bd-slate-200))', textColor = 'rgb(var(--fg-slate-800))';
                  if (isMatched) { bg = 'rgb(var(--bg-emerald-100))'; borderColor = 'rgb(var(--bd-emerald-500))'; textColor = 'rgb(var(--fg-emerald-800))'; }
                  else if (isWrong) { bg = 'rgb(var(--bg-red-100))'; borderColor = 'rgb(var(--bd-red-500))'; textColor = 'rgb(var(--fg-red-800))'; }
                  else if (isSel) { bg = 'rgb(var(--bg-plum-200))'; borderColor = 'rgb(var(--bd-violet-600))'; textColor = 'rgb(var(--fg-plum-900))'; }
                  return <button key={displayIdx} onClick={() => { if (!isMatched) setSelRight(displayIdx); }} disabled={isMatched} className="w-full text-left p-3 rounded-xl border-2 text-[12px] font-semibold transition active:scale-[0.99]" style={{ background: bg, borderColor, color: textColor, minHeight: 48 }}>{matchStep.pairs[origIdx].right}</button>;
                })}
              </div>
            </div>
            <p className="text-[12px] text-slate-500 mt-3 text-center">{matched.size}/{matchStep.pairs.length} 已配对</p>
            {matchDone && (
              <div className="mt-4 rounded-2xl p-4 animate-fade-in" style={{ background: 'rgb(var(--bg-emerald-50))', border: '1px solid rgb(var(--bd-emerald-200))' }}>
                <p className="text-[12px] font-black uppercase tracking-widest mb-1 text-emerald-700">全部配对正确</p>
                <p className="text-[14px] leading-relaxed text-emerald-900">{linkifyTerms(matchStep.explanation)}</p>
              </div>
            )}
          </div>
        )}
        {step.type === 'verse_fill' && verseStep && (() => {
          const usedSet = new Set(vfFilled.filter(v => v !== null) as number[]);
          const handleBankTap = (bankIdx: number) => {
            if (vfRevealed || usedSet.has(bankIdx)) return;
            const firstEmpty = vfFilled.findIndex(v => v === null);
            if (firstEmpty < 0) return;
            const next = [...vfFilled]; next[firstEmpty] = bankIdx; setVfFilled(next);
          };
          const handleSlotTap = (slotIdx: number) => {
            if (vfRevealed || vfFilled[slotIdx] === null) return;
            const next = [...vfFilled]; next[slotIdx] = null; setVfFilled(next);
          };
          const parts = verseStep.template.split('___');
          const allCorrect = vfRevealed && vfFilled.every((v, i) => v !== null && wordBank[v] === verseStep.blanks[i]);
          return (
            <div className="animate-fade-in">
              <div className="flex items-center mb-3"><BookOpen size={18} className="mr-2 text-navy-900" /><p className="text-[12px] font-black tracking-widest text-navy-900 uppercase">填一填 · 经文记忆</p></div>
              <div className="rounded-2xl p-5 mb-4" style={{ background: 'rgb(var(--bg-gold-50))', border: '1px solid rgb(var(--bd-orange-200))' }}>
                <p className="text-[16px] text-slate-800 leading-loose font-medium">
                  「
                  {parts.map((text, i) => (
                    <React.Fragment key={i}>
                      <span>{text}</span>
                      {i < parts.length - 1 && (() => {
                        const slotVal = vfFilled[i];
                        const isCorrect = vfRevealed && slotVal !== null && wordBank[slotVal] === verseStep.blanks[i];
                        const isWrong = vfRevealed && slotVal !== null && wordBank[slotVal] !== verseStep.blanks[i];
                        let bg = 'rgb(var(--bg-white))', border = '2px dashed rgb(var(--bd-gold-400))', color = 'rgb(var(--fg-gold-800))';
                        if (slotVal !== null) { bg = 'rgb(var(--bg-amber-50))'; border = '2px solid rgb(var(--bd-gold-500))'; }
                        if (isCorrect) { bg = 'rgb(var(--bg-emerald-100))'; border = '2px solid rgb(var(--bd-emerald-500))'; color = 'rgb(var(--fg-emerald-800))'; }
                        if (isWrong) { bg = 'rgb(var(--bg-red-100))'; border = '2px solid rgb(var(--bd-red-500))'; color = 'rgb(var(--fg-red-800))'; }
                        return (
                          <button
                            onClick={() => handleSlotTap(i)}
                            disabled={vfRevealed || slotVal === null}
                            className="inline-flex items-center justify-center mx-1 rounded-lg font-black active:scale-95 transition"
                            style={{ minWidth: 48, padding: '2px 8px', background: bg, border, color, fontSize: 16, verticalAlign: 'middle' }}
                          >
                            {slotVal !== null ? wordBank[slotVal] : <span style={{ opacity: 0.4 }}>＿＿</span>}
                          </button>
                        );
                      })()}
                    </React.Fragment>
                  ))}
                  」
                </p>
                <p className="text-[12px] font-black text-gold-800 mt-3 tracking-wider">— {verseStep.reference}</p>
              </div>

              {/* Word bank */}
              <p className="text-[12px] font-black text-slate-500 uppercase tracking-widest mb-2">词库</p>
              <div className="flex flex-wrap" style={{ gap: 6 }}>
                {wordBank.map((w, i) => {
                  const used = usedSet.has(i);
                  return (
                    <button
                      key={i}
                      onClick={() => handleBankTap(i)}
                      disabled={vfRevealed || used}
                      className="rounded-xl border-2 font-black active:scale-95 transition"
                      style={{
                        padding: '8px 14px',
                        background: used ? 'rgb(var(--bg-slate-100))' : 'rgb(var(--bg-white))',
                        borderColor: used ? 'rgb(var(--bd-slate-200))' : 'rgb(var(--bd-navy-900))',
                        color: used ? 'rgb(var(--fg-slate-400))' : 'rgb(var(--fg-navy-900))',
                        fontSize: 14,
                        textDecoration: used ? 'line-through' : 'none',
                        opacity: used ? 0.5 : 1,
                      }}
                    >{w}</button>
                  );
                })}
              </div>

              {!vfRevealed && (
                <p className="text-[12px] text-slate-500 mt-3 text-center">点击词库填空，点已填的字可清空。</p>
              )}

              {/* Submit button (inline, only for verse_fill) */}
              {!vfRevealed && verseAllFilled && (
                <button onClick={() => { grade(vfFilled.every((v, i) => v !== null && wordBank[v] === verseStep.blanks[i])); setVfRevealed(true); }} className="mt-4 w-full py-3 bg-navy-900 text-white rounded-xl font-bold text-sm active:scale-[0.99]">
                  提交答案
                </button>
              )}

              {vfRevealed && (
                <div className="mt-4 rounded-2xl p-4 animate-fade-in" style={{ background: allCorrect ? 'rgb(var(--bg-emerald-50))' : 'rgb(var(--bg-amber-50))', border: `1px solid ${allCorrect ? 'rgb(var(--bd-emerald-200))' : 'rgb(var(--bd-amber-300))'}` }}>
                  <p className="text-[12px] font-black uppercase tracking-widest mb-1" style={{ color: allCorrect ? 'rgb(var(--fg-emerald-800))' : 'rgb(var(--fg-amber-800))' }}>
                    {allCorrect ? '全部填对' : '正确答案'}
                  </p>
                  {!allCorrect && (
                    <p className="text-[12px] text-amber-900 mb-2">正确填空：<span className="font-black">{verseStep.blanks.join(' / ')}</span></p>
                  )}
                  <p className="text-[14px] leading-relaxed" style={{ color: allCorrect ? 'rgb(var(--fg-emerald-900))' : 'rgb(var(--fg-amber-900))' }}>{linkifyTerms(verseStep.explanation)}</p>
                </div>
              )}
            </div>
          );
        })()}
        {step.type === 'gospel_express' && gospelStep && (() => {
          const elapsed = gospelStartedAt ? Math.floor((Date.now() + gospelTick * 0 - gospelStartedAt) / 1000) : 0;
          const detected = gospelStep.elements.map(el => ({ el, hit: el.keywords.some(k => gospelText.includes(k)) }));
          const score = detected.filter(d => d.hit).length;
          const total = gospelStep.elements.length;
          const handleSubmit = () => {
            setGospelSubmitted(true);
            setState(s => ({ ...s, lastGospelExpression: { text: gospelText, savedAt: new Date().toISOString(), score, total } }));
          };
          const handleRetry = () => {
            setGospelText(''); setGospelSubmitted(false); setGospelStartedAt(null);
          };
          return (
            <div className="animate-fade-in">
              <div className="flex items-center mb-3"><Activity size={18} className="mr-2 text-rose-700" /><p className="text-[12px] font-black tracking-widest text-rose-700 uppercase">讲一讲 · 30 秒福音表达</p></div>
              <p className="text-[14px] text-slate-700 leading-relaxed mb-4">{linkifyTerms(gospelStep.prompt)}</p>

              {/* Timer indicator (suggestive, not enforced) */}
              {gospelStartedAt !== null && !gospelSubmitted && (
                <div className="mb-3 flex items-center justify-between bg-rose-50 border border-rose-100 rounded-xl px-3 py-2">
                  <span className="text-[12px] font-black text-rose-700 flex items-center" style={{ gap: 4 }}>
                    <Activity size={12} /> 已用 {elapsed} 秒
                  </span>
                  <span className="text-[12px] text-rose-700">建议 30 秒内完成 · 可超时</span>
                </div>
              )}

              <textarea aria-label="开始打字...（基督教到底在讲什么？）"
                value={gospelText}
                onChange={(e) => {
                  setGospelText(e.target.value);
                  if (gospelStartedAt === null && e.target.value.length > 0) setGospelStartedAt(Date.now());
                }}
                disabled={gospelSubmitted}
                placeholder="开始打字...（基督教到底在讲什么？）"
                className="w-full bg-white border border-slate-200 rounded-2xl p-4 text-[14px] min-h-[140px] outline-none focus:ring-2 focus:ring-navy-900/20 resize-none disabled:bg-slate-50"
              />

              {/* Live element detection */}
              <div className="mt-4 grid grid-cols-1" style={{ gap: 6 }}>
                {detected.map(({ el, hit }) => (
                  <div
                    key={el.id}
                    className="flex items-center p-2.5 rounded-xl border transition-all"
                    style={{
                      background: hit ? 'rgb(var(--bg-emerald-50))' : 'rgb(var(--bg-white))',
                      borderColor: hit ? 'rgb(var(--bd-emerald-200))' : 'rgb(var(--bd-slate-200))',
                      gap: 8,
                    }}
                  >
                    <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 22, height: 22, background: hit ? 'rgb(var(--bg-emerald-500))' : 'rgb(var(--bg-slate-100))' }}>
                      {hit ? <Check size={12} color="rgb(var(--fg-white))" strokeWidth={3} /> : <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`text-[12px] font-bold ${hit ? 'text-emerald-800' : 'text-slate-600'}`}>{el.label}</p>
                      {gospelSubmitted && !hit && (
                        <p className="text-[12px] text-slate-500 mt-0.5">{el.tip}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Score after submit */}
              {gospelSubmitted && (
                <div className="mt-4 rounded-2xl p-4 animate-fade-in" style={{ background: score === total ? 'rgb(var(--bg-emerald-50))' : 'rgb(var(--bg-amber-50))', border: `1px solid ${score === total ? 'rgb(var(--bd-emerald-200))' : 'rgb(var(--bd-amber-300))'}` }}>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[12px] font-black uppercase tracking-widest" style={{ color: score === total ? 'rgb(var(--fg-emerald-800))' : 'rgb(var(--fg-amber-800))' }}>提到的要点</p>
                    <p className="text-[18px] font-black" style={{ color: score === total ? 'rgb(var(--fg-emerald-500))' : 'rgb(var(--fg-amber-600))' }}>{score} / {total}</p>
                  </div>
                  <p className="text-[12px] leading-relaxed" style={{ color: score === total ? 'rgb(var(--fg-emerald-900))' : 'rgb(var(--fg-amber-900))' }}>
                    这里只核对文字里有没有出现这些要点，不评价讲得好不好。可以讲给一位弟兄姊妹听，请对方说说听懂了什么。
                  </p>
                </div>
              )}

              {/* Action buttons */}
              {!gospelSubmitted ? (
                <button
                  onClick={handleSubmit}
                  disabled={gospelText.trim().length < 10}
                  className="mt-4 w-full py-3 bg-navy-900 text-white rounded-xl font-bold text-sm disabled:opacity-50 transition active:scale-[0.99]"
                >
                  {gospelText.trim().length < 10 ? '至少写 10 个字再提交' : '提交我的表达'}
                </button>
              ) : (
                <button
                  onClick={handleRetry}
                  className="mt-4 w-full py-3 bg-white text-navy-900 border border-slate-200 rounded-xl font-bold text-sm active:scale-[0.99]"
                >
                  重新表达
                </button>
              )}
            </div>
          );
        })()}
        {step.type === 'order_seq' && orderStep && (() => {
          const usedSet = new Set(orderPicks);
          const handleBankTap = (bankIdx: number) => {
            if (orderRevealed || usedSet.has(bankIdx)) return;
            if (orderPicks.length >= orderStep.items.length) return;
            setOrderPicks([...orderPicks, bankIdx]);
          };
          const handleSlotTap = (slotIdx: number) => {
            if (orderRevealed) return;
            const next = [...orderPicks];
            next.splice(slotIdx, 1);
            setOrderPicks(next);
          };
          const allCorrect = orderRevealed && orderPicks.every((bIdx, slot) => orderBank[bIdx] === slot);
          return (
            <div className="animate-fade-in">
              <div className="flex items-center mb-3"><Layers size={18} className="mr-2 text-purple-600" /><p className="text-[12px] font-black tracking-widest text-purple-600 uppercase">排一排 · 顺序挑战</p></div>
              <p className="text-[14px] text-slate-700 leading-relaxed mb-4">{linkifyTerms(orderStep.prompt)}</p>

              {/* Sequence slots (top) */}
              <p className="text-[12px] font-black text-slate-500 uppercase tracking-widest mb-2">你的排序</p>
              <div className="space-y-2 mb-4">
                {orderStep.items.map((_, slotIdx) => {
                  const bankIdx = orderPicks[slotIdx];
                  const filled = bankIdx !== undefined;
                  const item = filled ? orderStep.items[orderBank[bankIdx]] : null;
                  const isCorrect = orderRevealed && filled && orderBank[bankIdx] === slotIdx;
                  const isWrong = orderRevealed && filled && orderBank[bankIdx] !== slotIdx;
                  let bg = 'rgb(var(--bg-white))', border = '2px dashed rgb(var(--bd-slate-300))', textColor = 'rgb(var(--fg-slate-400))';
                  if (filled && !orderRevealed) { bg = 'rgb(var(--bg-plum-200))'; border = '2px solid rgb(var(--bd-violet-600))'; textColor = 'rgb(var(--fg-plum-900))'; }
                  if (isCorrect) { bg = 'rgb(var(--bg-emerald-100))'; border = '2px solid rgb(var(--bd-emerald-500))'; textColor = 'rgb(var(--fg-emerald-800))'; }
                  if (isWrong) { bg = 'rgb(var(--bg-red-100))'; border = '2px solid rgb(var(--bd-red-500))'; textColor = 'rgb(var(--fg-red-800))'; }
                  return (
                    <button
                      key={slotIdx}
                      onClick={() => filled && handleSlotTap(slotIdx)}
                      disabled={orderRevealed || !filled}
                      className="w-full text-left p-3 rounded-xl flex items-center transition active:scale-[0.99]"
                      style={{ background: bg, border, color: textColor, gap: 10, minHeight: 56 }}
                    >
                      <div className="flex items-center justify-center rounded-full flex-shrink-0 font-black" style={{ width: 24, height: 24, background: filled ? textColor : 'rgb(var(--bg-slate-200))', color: filled ? 'rgb(var(--fg-white))' : 'rgb(var(--fg-slate-400))', fontSize: 12 }}>
                        {slotIdx + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        {filled ? (
                          <>
                            <p className="text-[14px] font-black">{item!.label}</p>
                            {item!.hint && <p className="text-[12px] mt-0.5 opacity-70">{item!.hint}</p>}
                          </>
                        ) : (
                          <p className="text-[12px] font-bold italic">点下方选项填入</p>
                        )}
                      </div>
                      {isCorrect && <Check size={16} className="text-emerald-700 flex-shrink-0" strokeWidth={3} />}
                      {isWrong && <X size={16} className="text-rose-700 flex-shrink-0" strokeWidth={3} />}
                    </button>
                  );
                })}
              </div>

              {/* Word bank */}
              <p className="text-[12px] font-black text-slate-500 uppercase tracking-widest mb-2">可选项</p>
              <div className="flex flex-wrap" style={{ gap: 6 }}>
                {orderBank.map((origIdx, bIdx) => {
                  const used = usedSet.has(bIdx);
                  return (
                    <button
                      key={bIdx}
                      onClick={() => handleBankTap(bIdx)}
                      disabled={orderRevealed || used}
                      className="rounded-xl border-2 font-black active:scale-95 transition"
                      style={{
                        padding: '8px 14px',
                        background: used ? 'rgb(var(--bg-slate-100))' : 'rgb(var(--bg-white))',
                        borderColor: used ? 'rgb(var(--bd-slate-200))' : 'rgb(var(--bd-violet-600))',
                        color: used ? 'rgb(var(--fg-slate-400))' : 'rgb(var(--fg-plum-900))',
                        fontSize: 14,
                        opacity: used ? 0.5 : 1,
                        textDecoration: used ? 'line-through' : 'none',
                      }}
                    >{orderStep.items[origIdx].label}</button>
                  );
                })}
              </div>

              {!orderRevealed && (
                <p className="text-[12px] text-slate-500 mt-3 text-center">点选项加入下一格 · 点已填的格清空</p>
              )}

              {/* Submit / explanation */}
              {!orderRevealed && orderAllPlaced && (
                <button onClick={() => { grade(orderPicks.every((bIdx, slot) => orderBank[bIdx] === slot)); setOrderRevealed(true); }} className="mt-4 w-full py-3 bg-navy-900 text-white rounded-xl font-bold text-sm active:scale-[0.99]">提交排序</button>
              )}
              {orderRevealed && (
                <div className="mt-4 rounded-2xl p-4 animate-fade-in" style={{ background: allCorrect ? 'rgb(var(--bg-emerald-50))' : 'rgb(var(--bg-amber-50))', border: `1px solid ${allCorrect ? 'rgb(var(--bd-emerald-200))' : 'rgb(var(--bd-amber-300))'}` }}>
                  <p className="text-[12px] font-black uppercase tracking-widest mb-1" style={{ color: allCorrect ? 'rgb(var(--fg-emerald-800))' : 'rgb(var(--fg-amber-800))' }}>
                    {allCorrect ? '顺序全对' : '正确顺序'}
                  </p>
                  {!allCorrect && (
                    <p className="text-[12px] mb-2 text-amber-900">{orderStep.items.map((it, i) => `${i + 1}. ${it.label}`).join(' → ')}</p>
                  )}
                  <p className="text-[14px] leading-relaxed" style={{ color: allCorrect ? 'rgb(var(--fg-emerald-900))' : 'rgb(var(--fg-amber-900))' }}>{linkifyTerms(orderStep.explanation)}</p>
                </div>
              )}
            </div>
          );
        })()}
        {step.type === 'reflect' && (
          <div className="animate-fade-in">
            <div className="flex items-center mb-3"><Heart size={18} className="mr-2 text-rose-700" /><p className="text-[12px] font-black tracking-widest text-rose-700 uppercase">想一想 · 生活应用</p></div>
            <h2 className="text-[18px] font-bold text-slate-900 leading-snug mb-4">{linkifyTerms(step.prompt)}</h2>
            <textarea aria-label="（可选）写下你的想法" value={reflectionInput} onChange={(e) => setReflectionInput(e.target.value)} placeholder="（可选）写下你的想法..." className="w-full bg-white border border-slate-200 rounded-2xl p-4 text-[14px] min-h-[120px] outline-none focus:ring-2 focus:ring-navy-900/20 resize-none" />
            <p className="text-[12px] text-slate-500 mt-2">写给自己的，只保存在这台设备上，不会上传。</p>
          </div>
        )}
        {step.type === 'prayer' && (
          <div className="animate-fade-in">
            <div className="flex items-center mb-3"><HandHeart size={18} className="mr-2 text-gold-800" /><p className="text-[12px] font-black tracking-widest text-gold-800 uppercase">祷一祷 · 一句回应</p></div>
            <div className="rounded-2xl p-5" style={{ background: 'rgb(var(--bg-gold-50))', border: '1px solid rgb(var(--bd-orange-200))' }}>
              <p className="text-[16px] text-slate-700 leading-relaxed">{step.text}</p>
            </div>
            <p className="text-[12px] text-slate-500 mt-2 text-center">读完这句，停顿默想片刻再继续。</p>
          </div>
        )}

        {/* Deep dive: shown on the final step if lesson has one */}
        {stepIdx === total - 1 && lesson && DEEP_DIVES[lesson.id] && (
          <DeepDiveBlock dive={DEEP_DIVES[lesson.id]} />
        )}

        {/* Cross-references: shown on the final step */}
        {stepIdx === total - 1 && lesson && (() => {
          const related = getRelatedLessons(lesson.id, 3);
          if (related.length === 0) return null;
          return (
            <section className="mt-8 pt-6 border-t border-slate-200 animate-fade-in">
              <p className="text-[12px] font-black tracking-widest text-slate-500 uppercase mb-3 flex items-center" style={{ gap: 4 }}>
                <Compass size={12} /> 本课关联 · 想继续探索？
              </p>
              <div className="space-y-2">
                {related.map(r => {
                  const lvl = r.levelId ? LEVELS.find(l => l.id === r.levelId) : null;
                  const trad = r.traditionId ? TRADITIONS.find(t => t.id === r.traditionId) : null;
                  const ctxLabel = lvl ? `${lvl.id} · ${lvl.title}` : trad?.name || '';
                  const tagBg = lvl?.baseColor || trad?.baseColor || 'rgb(var(--bg-slate-100))';
                  const tagColor = lvl?.titleColor || trad?.titleColor || 'rgb(var(--fg-slate-800))';
                  const isDone = !!state.progress[r.id];
                  return (
                    <button
                      key={r.id}
                      onClick={() => {
                        // Reset state for new lesson by re-routing
                        setRoute({ name: 'lesson', lessonId: r.id });
                        setStepIdx(0); setSelectedOption(null); setRevealed(false); setReflectionInput('');
                        setMatched(new Set()); setSelLeft(null); setSelRight(null); setWrongPair(null);
                      }}
                      className="w-full bg-white rounded-xl border border-slate-100 p-3 flex items-center text-left active:scale-[0.99] transition shadow-sm"
                      style={{ gap: 10 }}
                    >
                      <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 32, height: 32, background: isDone ? 'rgb(var(--bg-emerald-500))' : tagBg, color: isDone ? 'rgb(var(--fg-white))' : tagColor }}>
                        {isDone ? <Check size={14} strokeWidth={3} /> : <BookOpen size={14} />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[14px] font-bold text-slate-900 truncate">{r.title}</p>
                        <div className="flex items-center mt-0.5" style={{ gap: 6 }}>
                          <span className="text-[12px] font-black px-1.5 py-0.5 rounded-full" style={{ background: tagBg, color: tagColor }}>{ctxLabel}</span>
                          {isDone && <span className="text-[12px] text-emerald-700 font-bold">已学</span>}
                        </div>
                      </div>
                      <ChevronRight size={14} className="text-slate-300 flex-shrink-0" />
                    </button>
                  );
                })}
              </div>
              <p className="text-[12px] text-slate-500 mt-3 text-center">基于本课关键概念自动推荐</p>
            </section>
          );
        })()}
      </div>

      <div className="bg-white border-t border-slate-100 px-4 pt-3 flex" style={{ gap: 8, paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
        {stepIdx > 0 && (
          <button aria-label="上一步" onClick={() => { setStepIdx(stepIdx - 1); setSelectedOption(null); setRevealed(false); setMatched(new Set()); setSelLeft(null); setSelRight(null); setVfFilled([]); setVfRevealed(false); setGospelText(''); setGospelSubmitted(false); setGospelStartedAt(null); setOrderPicks([]); setOrderRevealed(false); }} className="tap px-4 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold text-sm flex items-center justify-center"><ChevronLeft size={16} /></button>
        )}
        {isQuiz && !revealed ? (
          <button onClick={() => { if (step.type === 'quiz_single' || step.type === 'quiz_life') grade(selectedOption === step.correctIndex); setRevealed(true); }} disabled={selectedOption === null} className="flex-1 py-3 bg-navy-900 text-white rounded-xl font-bold text-sm disabled:opacity-50 transition active:scale-[0.99]">提交答案</button>
        ) : (
          <button onClick={handleNext} disabled={!canAdvance} className="flex-1 py-3 bg-navy-900 text-white rounded-xl font-bold text-sm disabled:opacity-50 transition active:scale-[0.99] flex items-center justify-center">{stepIdx + 1 >= total ? '完成本关' : '下一步'} <ChevronRight size={16} className="ml-1" /></button>
        )}
      </div>

      {activeGlossaryTerm && GLOSSARY[activeGlossaryTerm] && (
        <Dialog title={activeGlossaryTerm} placement="sheet" onClose={() => setActiveGlossaryTerm(null)}>
          <p className="text-[16px] text-slate-800 leading-relaxed mb-4">{GLOSSARY[activeGlossaryTerm].brief}</p>
          {!!GLOSSARY[activeGlossaryTerm].refs?.length && (
            <p className="text-[14px] text-slate-600 mb-4">{GLOSSARY[activeGlossaryTerm].refs!.join('、')}</p>
          )}
          <button
            type="button"
            onClick={() => {
              const term = activeGlossaryTerm;
              setActiveGlossaryTerm(null);
              setRoute({ name: 'glossary', expandTerm: term });
            }}
            className="w-full min-h-[48px] bg-navy-900 text-white rounded-xl font-bold text-[16px]"
          >
            查看完整释义
          </button>
        </Dialog>
      )}

      <Toast message={favToast} />
    </div>
  );
};

export default LessonView;
