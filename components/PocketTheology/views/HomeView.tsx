import React, { useState, useMemo } from 'react';
import { LEVELS, LESSONS, BADGES, TRADITIONS } from '../constants';
import Dialog from '../../ui/Dialog';
import { todayStr, getWeekKey, getWeekRange, levelProgress, isLevelUnlocked } from '../helpers';
import { ChevronLeft, Flame, Cross, Sparkles, Star, Calendar, ChevronRight, Zap, Trophy, Map, Anchor, Layers, Brain, Heart, BookOpen, Lock, Check, Target } from 'lucide-react';
import { usePT } from '../ptContext';

const HomeView: React.FC = () => {
  const { state, setState, setRoute, onBack, recommendedLesson } = usePT();
  const recLevel = recommendedLesson ? LEVELS.find(l => l.id === recommendedLesson.levelId) : null;
  const today = todayStr();
  const [goalSettingOpen, setGoalSettingOpen] = useState(false);
  const weekKey = getWeekKey();
  const { start: weekStart, end: weekEnd } = getWeekRange();
  const lessonsThisWeek = useMemo(() => LESSONS.filter(l => {
    const p = state.progress[l.id];
    if (!p) return false;
    const t = new Date(p.completedAt);
    return t >= weekStart && t <= weekEnd;
  }), [state.progress, weekKey]);
  const dailyGoal = state.dailyGoalMinutes || 3;
  const minutesToday = useMemo(() => {
    return LESSONS.reduce((acc, l) => {
      const p = state.progress[l.id];
      if (!p) return acc;
      if (p.completedAt.slice(0, 10) !== today) return acc;
      return acc + l.estimatedMinutes;
    }, 0);
  }, [state.progress, today]);
  const goalDone = minutesToday >= dailyGoal;
  const goalPct = Math.min(minutesToday / dailyGoal, 1);
  const setGoal = (m: number) => {
    setState(s => ({ ...s, dailyGoalMinutes: m }));
    setGoalSettingOpen(false);
  };

  // Active learning level for header badge
  const activeLevel = recLevel || LEVELS[0];
  const activeLessons = LESSONS.filter(l => l.levelId === activeLevel.id && l.steps);
  const activeXpTotal = activeLessons.reduce((s, l) => s + l.xpReward, 0) || 100;
  const activeXpEarned = activeLessons.reduce((s, l) => s + (state.progress[l.id] ? l.xpReward : 0), 0);

  // Weekly goal: 7 lessons / week target
  const weeklyTarget = 7;

  return (
    <>
      {/* ============ Custom Header (fixed) ============ */}
      <div
        className="fixed top-0 left-0 right-0 max-w-md mx-auto z-[60]"
        style={{
          paddingTop: 'var(--safe-top)',
          paddingLeft: 8,
          paddingRight: 16,
          background: 'rgb(var(--bg-white))',
          boxShadow: '0 1px 0 rgb(var(--c-navy-950) / .04)',
        }}
      >
        <div className="h-14 flex items-center">
          <button type="button" aria-label="返回" onClick={onBack} className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-slate-900 active:bg-slate-100">
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
          <h1 className="flex-1 min-w-0 text-lg font-bold text-slate-900">口袋神学</h1>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
            <Flame size={18} className="text-orange-700" aria-hidden="true" />连续 {state.streak.current} 天
          </p>
        </div>
      </div>

      {/* Spacer to offset the fixed header */}
      <div aria-hidden style={{ height: 'calc(var(--safe-top) + 72px)' }} />

      <div className="px-4 pb-6" style={{ background: 'rgb(var(--bg-slate-50))', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* ============ Today Hero Card ============ */}
        <button
          onClick={() => recommendedLesson && setRoute({ name: 'lesson', lessonId: recommendedLesson.id })}
          className="keep-colors relative overflow-hidden text-left active:scale-[0.99] transition"
          style={{
            borderRadius: 24,
            padding: '18px 20px',
            background: 'linear-gradient(135deg,rgb(var(--bg-indigo-500)) 0%,rgb(var(--bg-indigo-500)) 100%)',
            minHeight: 164,
            boxShadow: '0 10px 30px rgb(var(--c-indigo-500) / .28)',
          }}
        >
          {/* Decorative right-side illustration */}
          <div className="absolute right-0 top-0 bottom-0 pointer-events-none" style={{ width: 170 }}>
            {/* Glow window */}
            <div className="absolute" style={{ right: 14, top: 22, width: 76, height: 96, borderRadius: '38px 38px 8px 8px', background: 'linear-gradient(180deg,rgb(var(--bg-amber-200)) 0%,rgb(var(--bg-amber-400)) 60%,rgb(var(--bg-orange-400)) 100%)', boxShadow: '0 0 28px rgb(var(--c-amber-300) / .45)' }}>
              <div className="absolute inset-1.5 flex items-center justify-center" style={{ borderRadius: '34px 34px 6px 6px', border: '2px solid rgb(var(--bd-white) / .5)' }}>
                <Cross size={26} color="rgb(var(--fg-white))" strokeWidth={2.6} />
              </div>
            </div>
            {/* Book */}
            <div className="absolute" style={{ right: 22, bottom: 14, width: 88, height: 46, borderRadius: 8, background: 'linear-gradient(135deg,rgb(var(--bg-navy-900)),rgb(var(--bg-navy-800)))', transform: 'rotate(-6deg)', boxShadow: '0 6px 14px rgba(0,0,0,0.25)' }}>
              <div className="absolute inset-1.5 flex items-center justify-center" style={{ background: 'rgb(var(--bg-slate-50))', borderRadius: 4 }}>
                <Cross size={14} color="rgb(var(--fg-gold-500))" strokeWidth={3} />
              </div>
            </div>
            {/* Clouds */}
            <div className="absolute" style={{ right: 90, top: 14, width: 36, height: 12, borderRadius: 999, background: 'rgba(255,255,255,0.35)' }} />
            <div className="absolute" style={{ right: 110, top: 50, width: 22, height: 8, borderRadius: 999, background: 'rgba(255,255,255,0.28)' }} />
            {/* Sparkles */}
            <Sparkles size={12} className="absolute" style={{ right: 14, top: 8, color: 'rgb(var(--fg-amber-200))' }} />
            <Sparkles size={9} className="absolute" style={{ right: 80, top: 80, color: 'rgb(var(--fg-white) / .7)' }} />
            <Sparkles size={10} className="absolute" style={{ right: 132, bottom: 30, color: 'rgb(var(--fg-white) / .7)' }} />
          </div>

          {/* Target icon ring */}
          <div className="flex items-start" style={{ gap: 14 }}>
            <div className="flex items-center justify-center flex-shrink-0 relative" style={{ width: 56, height: 56 }}>
              <div className="absolute inset-0 rounded-full" style={{ background: 'rgba(255,255,255,0.18)' }} />
              <div className="absolute inset-2 rounded-full" style={{ background: 'rgba(255,255,255,0.28)' }} />
              <div className="absolute inset-3.5 rounded-full flex items-center justify-center" style={{ background: 'rgb(var(--bg-white))' }}>
                <Star size={20} color="rgb(var(--fg-amber-400))" fill="rgb(var(--fg-amber-400))" strokeWidth={2.4} />
              </div>
            </div>
            <div className="flex-1 min-w-0 relative" style={{ zIndex: 1 }}>
              <p className="text-[12px] font-bold text-white/80 leading-none">今日学习</p>
              <p className="text-[30px] font-black text-white leading-none mt-1.5">{minutesToday} <span className="text-[18px] font-black text-white/85">/ {dailyGoal} 分钟</span></p>
              <div className="overflow-hidden mt-3" style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.32)', maxWidth: 200 }}>
                <div style={{ width: `${Math.max(goalPct * 100, 3)}%`, height: '100%', borderRadius: 999, background: 'rgb(var(--bg-white))' }} />
              </div>
              {goalDone && <p className="text-[14px] text-white mt-2.5 font-semibold leading-tight">今日目标已完成</p>}
            </div>
          </div>
        </button>

        {/* ============ 本周进度 ============ */}
        <button
          type="button"
          onClick={() => setRoute({ name: 'weekly' })}
          className="w-full min-h-[56px] flex items-center gap-3 px-4 rounded-2xl border border-slate-200 bg-white text-left active:bg-slate-50"
        >
          <Calendar size={20} className="text-navy-900 shrink-0" aria-hidden="true" />
          <span className="flex-1 text-[16px] text-slate-900">本周已完成 <b>{lessonsThisWeek.length}</b> / {weeklyTarget} 关</span>
          <ChevronRight size={18} className="text-slate-400 shrink-0" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setGoalSettingOpen(true)}
          className="w-full min-h-[56px] flex items-center gap-3 px-4 rounded-2xl border border-slate-200 bg-white text-left active:bg-slate-50"
        >
          <Target size={20} className="text-navy-900 shrink-0" aria-hidden="true" />
          <span className="flex-1 text-[16px] text-slate-900">每日目标 <b>{dailyGoal}</b> 分钟</span>
          <ChevronRight size={18} className="text-slate-400 shrink-0" aria-hidden="true" />
        </button>

        {/* ============ Featured Lesson Card ============ */}
        {recommendedLesson && (
          <button
            onClick={() => setRoute({ name: 'lesson', lessonId: recommendedLesson.id })}
            className="keep-colors relative overflow-hidden text-left active:scale-[0.99] transition w-full"
            style={{
              borderRadius: 24,
              padding: '16px 18px',
              background: 'linear-gradient(180deg,rgb(var(--bg-navy-900)) 0%,rgb(var(--bg-navy-900)) 60%,rgb(var(--bg-indigo-950)) 100%)',
              minHeight: 174,
              boxShadow: '0 10px 26px rgb(var(--c-navy-900) / .32)',
            }}
          >
            {/* Mountain + night sky illustration */}
            <div className="absolute inset-0 pointer-events-none" aria-hidden>
              {/* Stars */}
              <div className="absolute" style={{ top: 14, left: 60, width: 3, height: 3, borderRadius: 999, background: 'rgb(var(--bg-white))', opacity: 0.9 }} />
              <div className="absolute" style={{ top: 30, left: 130, width: 2, height: 2, borderRadius: 999, background: 'rgb(var(--bg-white))', opacity: 0.8 }} />
              <div className="absolute" style={{ top: 18, right: 70, width: 2, height: 2, borderRadius: 999, background: 'rgb(var(--bg-white))', opacity: 0.7 }} />
              <div className="absolute" style={{ top: 46, right: 30, width: 3, height: 3, borderRadius: 999, background: 'rgb(var(--bg-amber-200))', opacity: 0.9 }} />
              <div className="absolute" style={{ top: 64, right: 110, width: 2, height: 2, borderRadius: 999, background: 'rgb(var(--bg-white))', opacity: 0.6 }} />
              {/* Halo around cross */}
              <div className="absolute" style={{ top: 22, right: 70, width: 40, height: 40, borderRadius: 999, background: 'radial-gradient(circle, rgb(var(--bg-amber-200) / .45) 0%, rgb(var(--bg-amber-200) / 0) 65%)' }} />
              {/* Mountain SVG */}
              <svg
                className="absolute right-0 bottom-0"
                width="220"
                height="120"
                viewBox="0 0 220 120"
                fill="none"
                preserveAspectRatio="none"
              >
                <path d="M0 120 L40 70 L70 90 L110 35 L150 75 L185 55 L220 90 L220 120 Z" fill="rgb(var(--fg-navy-900))" />
                <path d="M85 120 L120 50 L140 75 L165 60 L195 95 L220 105 L220 120 Z" fill="rgb(var(--fg-navy-700))" opacity="0.85" />
                <path d="M110 35 L115 50 L105 50 Z" fill="rgb(var(--fg-white))" opacity="0.3" />
              </svg>
              {/* Cross on peak */}
              <div className="absolute flex items-center justify-center" style={{ top: 36, right: 78, width: 18, height: 18 }}>
                <Cross size={16} color="rgb(var(--fg-amber-200))" strokeWidth={3} />
              </div>
              {/* Path */}
              <svg className="absolute right-0 bottom-0" width="220" height="120" viewBox="0 0 220 120" fill="none" preserveAspectRatio="none">
                <path d="M30 118 Q 60 100 80 95 T 105 60" stroke="rgb(var(--fg-navy-500))" strokeWidth="2" strokeDasharray="3 4" strokeLinecap="round" fill="none" opacity="0.7" />
              </svg>
            </div>

            {/* Content */}
            <div className="relative" style={{ zIndex: 1 }}>
              <div className="inline-flex items-center" style={{ background: 'rgba(255,255,255,0.16)', borderRadius: 999, padding: '4px 10px', gap: 4, backdropFilter: 'blur(4px)' }}>
                <Sparkles size={10} color="rgb(var(--fg-amber-200))" />
                <p className="text-[12px] font-black text-amber-200 leading-none tracking-wide">今日推荐 · {recLevel?.id} {recLevel?.title}</p>
              </div>
              <h2 className="text-[24px] font-black text-white leading-tight mt-3 max-w-[220px]">{recommendedLesson.title}</h2>
              <p className="text-[12px] text-white/75 mt-1.5 font-bold">{recommendedLesson.estimatedMinutes} 分钟 · {recommendedLesson.steps?.length || 5} 步 · +{recommendedLesson.xpReward} XP</p>
              <div
                className="inline-flex items-center mt-3.5"
                style={{ background: 'rgb(var(--bg-amber-300))', color: 'rgb(var(--fg-navy-950))', borderRadius: 999, padding: '9px 14px 9px 16px', gap: 6, boxShadow: '0 6px 14px rgb(var(--c-amber-300) / .4)' }}
              >
                <span className="text-[14px] font-black">开始今天 {dailyGoal} 分钟</span>
                <ChevronRight size={14} strokeWidth={3} />
              </div>
            </div>
          </button>
        )}

        {/* ============ Stats Row ============ */}
        <div className="grid grid-cols-2" style={{ gap: 10 }}>
          <button onClick={() => setRoute({ name: 'badges' })} className="flex items-center text-left active:scale-95 transition" style={{ background: 'rgb(var(--bg-white))', borderRadius: 16, padding: '12px 12px', gap: 10, boxShadow: '0 4px 12px rgb(var(--c-navy-950) / .04)' }}>
            <div className="flex items-center justify-center flex-shrink-0" style={{ width: 34, height: 34, borderRadius: 12, background: 'rgb(var(--bg-orange-100))' }}>
              <Zap size={18} color="rgb(var(--fg-amber-400))" strokeWidth={2.4} fill="rgb(var(--fg-amber-400))" />
            </div>
            <div className="min-w-0">
              <p className="text-[18px] font-black text-slate-900 leading-none">{state.xp}</p>
              <p className="text-[12px] font-bold text-slate-500 mt-1 leading-none">总 XP</p>
            </div>
          </button>
          <button onClick={() => setRoute({ name: 'badges' })} className="flex items-center text-left active:scale-95 transition" style={{ background: 'rgb(var(--bg-white))', borderRadius: 16, padding: '12px 12px', gap: 10, boxShadow: '0 4px 12px rgb(var(--c-navy-950) / .04)' }}>
            <div className="flex items-center justify-center flex-shrink-0" style={{ width: 34, height: 34, borderRadius: 12, background: 'rgb(var(--bg-plum-100))' }}>
              <Trophy size={18} color="rgb(var(--fg-violet-500))" strokeWidth={2.4} />
            </div>
            <div className="min-w-0">
              <p className="text-[16px] font-black text-slate-900 leading-none">{state.badges.length}<span className="text-[12px] text-slate-500 font-bold"> / {BADGES.length}</span></p>
              <p className="text-[12px] font-bold text-slate-500 mt-1 leading-none">勋章</p>
            </div>
          </button>
        </div>

        {/* ============ Two Feature Cards ============ */}
        <div className="grid grid-cols-2" style={{ gap: 12 }}>
          <button
            onClick={() => setRoute({ name: 'map' })}
            className="relative overflow-hidden text-left active:scale-[0.98] transition"
            style={{ borderRadius: 24, padding: 16, background: 'linear-gradient(135deg,rgb(var(--bg-sage-600)) 0%,rgb(var(--bg-sage-400)) 100%)', minHeight: 134, color: 'rgb(var(--fg-white))', boxShadow: '0 8px 20px rgb(var(--c-sage-600) / .28)' }}
          >
            {/* Path + flag illustration */}
            <div className="absolute pointer-events-none" style={{ right: -6, bottom: -8, width: 110, height: 70 }} aria-hidden>
              <svg width="110" height="70" viewBox="0 0 110 70" fill="none">
                <path d="M0 60 Q 22 50 38 56 T 70 40 T 100 18" stroke="rgb(var(--fg-amber-200))" strokeWidth="3" strokeDasharray="0" strokeLinecap="round" fill="none" opacity="0.85" />
                <circle cx="98" cy="20" r="3" fill="rgb(var(--fg-white))" />
                <rect x="96" y="6" width="2" height="16" fill="rgb(var(--fg-white))" />
                <path d="M98 6 L 108 10 L 98 14 Z" fill="rgb(var(--fg-orange-500))" />
              </svg>
            </div>
            <div className="flex items-center justify-center" style={{ width: 32, height: 32, borderRadius: 12, background: 'rgba(255,255,255,0.22)' }}>
              <Map size={18} color="rgb(var(--fg-white))" strokeWidth={2.4} />
            </div>
            <p className="font-black text-[16px] leading-tight mt-3">信仰成长地图</p>
            <p className="text-[12px] mt-1 opacity-85 font-bold">L0 → L8 进阶</p>
            <div className="flex items-center mt-2" style={{ gap: 4 }}>
              <p className="text-[12px] opacity-75 font-bold">{LEVELS.length} 级 · 进度路线</p>
              <ChevronRight size={11} strokeWidth={3} className="opacity-80" />
            </div>
          </button>
          <button
            onClick={() => setRoute({ name: 'traditions' })}
            className="relative overflow-hidden text-left active:scale-[0.98] transition"
            style={{ borderRadius: 24, padding: 16, background: 'linear-gradient(135deg,rgb(var(--bg-indigo-500)) 0%,rgb(var(--bg-plum-500)) 100%)', minHeight: 134, color: 'rgb(var(--fg-white))', boxShadow: '0 8px 20px rgb(var(--c-indigo-500) / .28)' }}
          >
            {/* Book + anchor illustration */}
            <div className="absolute pointer-events-none" style={{ right: 8, bottom: 8, width: 78, height: 60 }} aria-hidden>
              <div className="absolute" style={{ right: 4, bottom: 6, width: 70, height: 28, borderRadius: 4, background: 'rgb(var(--bg-white) / .85)', transform: 'rotate(-4deg)' }}>
                <div className="absolute inset-1" style={{ background: 'rgb(var(--bg-plum-100))', borderRadius: 4 }} />
                <div className="absolute" style={{ left: 34, top: 0, bottom: 0, width: 1.5, background: 'rgb(var(--bg-plum-500))', opacity: 0.6 }} />
              </div>
              <Anchor size={24} className="absolute" style={{ right: 24, top: 4, color: 'rgb(var(--fg-white))' }} strokeWidth={2.6} />
            </div>
            <div className="flex items-center justify-center" style={{ width: 32, height: 32, borderRadius: 12, background: 'rgba(255,255,255,0.22)' }}>
              <Anchor size={18} color="rgb(var(--fg-white))" strokeWidth={2.4} />
            </div>
            <p className="font-black text-[16px] leading-tight mt-3">信仰传统路线</p>
            <p className="text-[12px] mt-1 opacity-85 font-bold">共同核心 + 宗派视角</p>
            <div className="flex items-center mt-2" style={{ gap: 4 }}>
              <p className="text-[12px] opacity-75 font-bold">{TRADITIONS.length} 个传统</p>
              <ChevronRight size={11} strokeWidth={3} className="opacity-80" />
            </div>
          </button>
        </div>

        {/* ============ Tool Shortcuts ============ */}
        <div className="grid grid-cols-4" style={{ background: 'rgb(var(--bg-white))', borderRadius: 16, padding: '14px 6px', gap: 4, boxShadow: '0 4px 12px rgb(var(--c-navy-950) / .04)' }}>
          {[
            { label: '宗派比较', icon: Layers, color: 'rgb(var(--fg-blue-600))', bg: 'rgb(var(--bg-sky-100))', onClick: () => setRoute({ name: 'topics' }) },
            { label: '复习中心', icon: Brain, color: 'rgb(var(--fg-sage-500))', bg: 'rgb(var(--bg-sage-50))', onClick: () => setRoute({ name: 'review' }) },
            { label: '灵修日志', icon: Heart, color: 'rgb(var(--fg-wine-400))', bg: 'rgb(var(--bg-rose-100))', onClick: () => setRoute({ name: 'journal' }), badge: state.journal.length || undefined },
            { label: '神学词典', icon: BookOpen, color: 'rgb(var(--fg-amber-500))', bg: 'rgb(var(--bg-orange-100))', onClick: () => setRoute({ name: 'glossary' }) },
          ].map((q: any) => (
            <button key={q.label} onClick={q.onClick} className="flex flex-col items-center text-center active:scale-95 transition relative" style={{ padding: '6px 4px' }}>
              {q.badge && <span className="absolute text-[12px] font-black text-white rounded-full leading-none flex items-center justify-center" style={{ top: 0, right: 8, background: 'rgb(var(--bg-violet-500))', width: 16, height: 16, boxShadow: '0 2px 4px rgb(var(--c-violet-500) / .4)' }}>{q.badge}</span>}
              <div className="flex items-center justify-center" style={{ width: 42, height: 42, borderRadius: 16, background: q.bg }}>
                <q.icon size={20} color={q.color} strokeWidth={2.4} />
              </div>
              <p className="text-[12px] font-bold mt-1.5 leading-none" style={{ color: 'rgb(var(--fg-navy-950))' }}>{q.label}</p>
            </button>
          ))}
        </div>

        {/* ============ Life Tree Preview ============ */}
        <section style={{ background: 'rgb(var(--bg-white))', borderRadius: 24, padding: '14px 14px 16px', boxShadow: '0 4px 12px rgb(var(--c-navy-950) / .04)' }} className="relative overflow-hidden">
          {/* Decorative plant branch right-bottom */}
          <div className="absolute pointer-events-none" style={{ right: -6, bottom: 6, width: 84, height: 96 }} aria-hidden>
            <svg width="84" height="96" viewBox="0 0 84 96" fill="none">
              <path d="M40 96 Q 40 60 50 30 Q 56 14 70 6" stroke="rgb(var(--fg-sage-500))" strokeWidth="3" strokeLinecap="round" fill="none" />
              <ellipse cx="58" cy="22" rx="11" ry="6" fill="rgb(var(--fg-sage-300))" transform="rotate(-25 58 22)" />
              <ellipse cx="48" cy="42" rx="10" ry="5.5" fill="rgb(var(--fg-sage-200))" transform="rotate(20 48 42)" />
              <ellipse cx="64" cy="46" rx="9" ry="5" fill="rgb(var(--fg-sage-400))" transform="rotate(-15 64 46)" />
              <ellipse cx="42" cy="60" rx="9" ry="5" fill="rgb(var(--fg-sage-300))" transform="rotate(-10 42 60)" />
              <ellipse cx="56" cy="72" rx="8" ry="4.5" fill="rgb(var(--fg-sage-200))" transform="rotate(25 56 72)" />
            </svg>
          </div>

          <div className="flex items-center justify-between mb-3 relative" style={{ zIndex: 1 }}>
            <div>
              <h3 className="text-[16px] font-black text-slate-900 leading-none">生命树</h3>
              <p className="text-[12px] text-slate-600 mt-1.5 leading-none">现在 {activeLevel.id} {activeLevel.title} · {activeXpEarned}/{activeXpTotal} XP</p>
            </div>
            <button onClick={() => setRoute({ name: 'map' })} className="min-h-[44px] pl-3 text-[14px] text-navy-700 font-bold flex items-center active:scale-95 transition">查看详情<ChevronRight size={12} strokeWidth={2.6} /></button>
          </div>

          {/* Two-row horizontal step path */}
          <div className="relative" style={{ zIndex: 1 }}>
            {[0, 5].map(rowStart => (
              <div key={rowStart} className="grid grid-cols-5 relative" style={{ marginBottom: rowStart === 0 ? 14 : 0 }}>
                {/* Connector line */}
                <div className="absolute pointer-events-none" style={{ top: 22, left: '10%', right: '10%', height: 2, background: 'rgb(var(--bg-slate-200))', borderRadius: 999 }} />
                {LEVELS.slice(rowStart, rowStart + 5).map(lvl => {
                  const prog = levelProgress(lvl.id, state.progress);
                  const lock = isLevelUnlocked(lvl.id, state.progress);
                  const Icon = lvl.icon;
                  const completed = prog.ratio >= 1;
                  const inProgress = prog.ratio > 0 && prog.ratio < 1;
                  const isLocked = !lock.unlocked;
                  let nodeColor = 'rgb(var(--fg-slate-300))';
                  let bgColor = 'rgb(var(--bg-slate-100))';
                  if (completed) { nodeColor = 'rgb(var(--fg-violet-500))'; bgColor = 'rgb(var(--bg-plum-100))'; }
                  else if (inProgress) { nodeColor = 'rgb(var(--fg-amber-400))'; bgColor = 'rgb(var(--bg-orange-100))'; }
                  return (
                    <button
                      key={lvl.id}
                      onClick={() => lock.unlocked && setRoute({ name: 'levelDetail', levelId: lvl.id })}
                      disabled={isLocked}
                      className="flex flex-col items-center text-center active:scale-95 transition disabled:cursor-not-allowed relative"
                      style={{ zIndex: 1 }}
                    >
                      <div
                        className="relative flex items-center justify-center"
                        style={{ width: 44, height: 44, borderRadius: '50%', background: bgColor, border: `2px solid ${nodeColor === 'rgb(var(--bd-slate-300))' ? 'rgb(var(--bd-slate-200))' : nodeColor}` }}
                      >
                        {isLocked ? <Lock size={16} color="rgb(var(--fg-slate-400))" strokeWidth={2.4} /> : <Icon size={18} color={nodeColor} strokeWidth={2.4} />}
                        {(completed || inProgress) && (
                          <span className="absolute -top-1 -right-1 flex items-center justify-center" style={{ width: 14, height: 14, borderRadius: 999, background: completed ? 'rgb(var(--bg-amber-300))' : 'rgb(var(--bg-amber-300))', border: '2px solid rgb(var(--bd-white))' }}>
                            <Star size={6} color="rgb(var(--fg-white))" fill="rgb(var(--fg-white))" strokeWidth={0} />
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] font-semibold mt-1.5 leading-tight" style={{ color: isLocked ? 'rgb(var(--fg-slate-600))' : 'rgb(var(--fg-navy-950))' }}>{lvl.title}</p>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Legend */}
          <div className="flex items-center justify-around mt-4 pt-3 relative" style={{ borderTop: '1px solid rgb(var(--bd-slate-100))', zIndex: 1 }}>
            <span className="flex items-center text-[12px] font-bold text-slate-500"><span className="w-2 h-2 rounded-full mr-1.5" style={{ background: 'rgb(var(--bg-sage-400))' }} />已完成</span>
            <span className="flex items-center text-[12px] font-bold text-slate-500"><span className="w-2 h-2 rounded-full mr-1.5" style={{ background: 'rgb(var(--bg-amber-400))' }} />进行中</span>
            <span className="flex items-center text-[12px] font-bold text-slate-500"><Lock size={10} className="text-slate-500 mr-1" />未解锁</span>
          </div>
        </section>
      </div>

      {goalSettingOpen && (
        <Dialog title="设定每日目标" placement="sheet" onClose={() => setGoalSettingOpen(false)}>
            <p className="text-sm text-slate-600 mb-4">小而稳，胜过大而稀。可以随时调整。</p>
            <div className="space-y-2">
              {[
                { value: 1, label: '极简', desc: '1-2 分钟 · 通勤间隙' },
                { value: 3, label: '推荐', desc: '3 分钟 · 一关刚刚好' },
                { value: 5, label: '稳健', desc: '5 分钟 · 一关 + 一句词典' },
                { value: 10, label: '深耕', desc: '10 分钟 · 2-3 关 + 复习' },
              ].map(opt => {
                const active = dailyGoal === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => setGoal(opt.value)}
                    className="w-full text-left p-3.5 rounded-2xl border-2 transition active:scale-[0.99] flex items-center justify-between"
                    style={{ background: active ? 'rgb(var(--bg-blue-600))' : 'rgb(var(--bg-white))', borderColor: active ? 'rgb(var(--bd-blue-600))' : 'rgb(var(--bd-slate-200))', color: active ? 'rgb(var(--fg-white))' : 'rgb(var(--fg-slate-800))' }}
                  >
                    <div>
                      <p className="text-[14px] font-black">{opt.value} 分钟 · {opt.label}</p>
                      <p className="text-[12px] mt-0.5" style={{ opacity: active ? 0.7 : 0.55 }}>{opt.desc}</p>
                    </div>
                    {active && <Check size={16} strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
        </Dialog>
      )}
    </>
  );
};

export default HomeView;
