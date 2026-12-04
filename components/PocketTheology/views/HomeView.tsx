import React, { useState, useMemo } from 'react';
import { LEVELS, LESSONS, BADGES, TRADITIONS } from '../constants';
import { todayStr, yesterdayStr, getWeekKey, getWeekRange, fmtDate, levelProgress, isLevelUnlocked } from '../helpers';
import { ChevronLeft, Award, Flame, Cross, Sparkles, Star, Calendar, ChevronRight, Zap, Trophy, Map, Anchor, Layers, Brain, Heart, BookOpen, Lock, X, Check, Target, Activity } from 'lucide-react';
import { usePT } from '../ptContext';
import { STOCK_PHOTOS } from '../../../services/stockPhotos';

const STOCK_STUDY_BG = STOCK_PHOTOS.libraryBooks;

const HomeView: React.FC = () => {
  const { state, setState, setRoute, onBack, recommendedLesson, currentTier } = usePT();
  const recLevel = recommendedLesson ? LEVELS.find(l => l.id === recommendedLesson.levelId) : null;
  const today = todayStr();
  const yesterday = yesterdayStr();
  const streakAtRisk = state.streak.current > 0 && state.streak.lastDate !== today && state.streak.lastDate === yesterday;
  const [goalSettingOpen, setGoalSettingOpen] = useState(false);
  const weekKey = getWeekKey();
  const { start: weekStart, end: weekEnd } = getWeekRange();
  const lessonsThisWeek = useMemo(() => LESSONS.filter(l => {
    const p = state.progress[l.id];
    if (!p) return false;
    const t = new Date(p.completedAt);
    return t >= weekStart && t <= weekEnd;
  }), [state.progress, weekKey]);
  const dow = new Date().getDay();
  const isWeekEnd = dow === 0 || dow === 5 || dow === 6;
  const weeklyBannerVisible = isWeekEnd && lessonsThisWeek.length > 0 && state.lastWeeklyReportSeen !== weekKey;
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
  const activeXpPct = activeXpTotal > 0 ? Math.min(activeXpEarned / activeXpTotal, 1) : 0;

  // Weekly goal: 7 lessons / week target
  const weeklyTarget = 7;
  const journalCount = state.journal.length;

  return (
    <>
      {/* ============ Custom Header (fixed) ============ */}
      <div
        className="fixed top-0 left-0 right-0 max-w-md mx-auto z-[60]"
        style={{
          paddingTop: 'var(--safe-top)',
          paddingBottom: 14,
          paddingLeft: 16,
          paddingRight: 16,
          background: '#F8FAFF',
          boxShadow: '0 1px 0 rgba(20,30,60,0.04)',
        }}
      >
        <div className="flex items-center" style={{ gap: 10 }}>
          <button
            onClick={onBack}
            className="flex items-center justify-center flex-shrink-0 active:scale-95 transition"
            style={{ width: 38, height: 38, borderRadius: 14, background: '#FFFFFF', boxShadow: '0 4px 14px rgba(20,30,60,0.06)' }}
          >
            <ChevronLeft size={20} className="text-slate-900" strokeWidth={2.6} />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-[19px] font-black text-slate-900 leading-none">口袋神学</h1>
            <p className="text-[11px] text-slate-500 mt-1.5 leading-none">每天 3 分钟，轻松学神学</p>
          </div>
          {/* L1 信仰入门 + XP progress */}
          <div
            className="flex items-center flex-shrink-0"
            style={{ background: '#FFFFFF', padding: '7px 10px 7px 8px', borderRadius: 14, gap: 7, boxShadow: '0 4px 14px rgba(20,30,60,0.06)' }}
          >
            <div className="flex items-center justify-center flex-shrink-0" style={{ width: 26, height: 26, borderRadius: '50%', background: 'linear-gradient(135deg,#FFE08A,#F7B84B)' }}>
              <Award size={14} color="#7A4A0F" strokeWidth={2.8} />
            </div>
            <div>
              <p className="text-[10px] font-black text-slate-900 leading-none">{activeLevel.id} {activeLevel.title}</p>
              <div className="flex items-center mt-1.5" style={{ gap: 4 }}>
                <div className="overflow-hidden" style={{ width: 52, height: 4, borderRadius: 999, background: '#F1F3F8' }}>
                  <div style={{ width: `${Math.max(activeXpPct * 100, 2)}%`, height: '100%', borderRadius: 999, background: 'linear-gradient(90deg,#F7B84B,#FFC857)' }} />
                </div>
                <p className="text-[8px] font-bold text-slate-400 leading-none">{activeXpEarned}/{activeXpTotal} XP</p>
              </div>
            </div>
          </div>
          {/* Streak */}
          <div
            className="flex items-center flex-shrink-0"
            style={{ background: '#FFFFFF', padding: '7px 11px 7px 9px', borderRadius: 14, gap: 6, boxShadow: '0 4px 14px rgba(20,30,60,0.06)' }}
          >
            <Flame size={18} className="text-orange-500" strokeWidth={2.4} fill="#FF7A3D" />
            <div>
              <p className="text-[14px] font-black text-slate-900 leading-none">{state.streak.current}</p>
              <p className="text-[8px] font-bold text-slate-400 leading-none mt-0.5">连续天数</p>
            </div>
          </div>
        </div>
      </div>

      {/* Spacer to offset the fixed header */}
      <div aria-hidden style={{ height: 'calc(var(--safe-top) + 52px)' }} />

      <div className="px-4 pb-6" style={{ background: '#F8FAFF', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* ============ Today Hero Card ============ */}
        <button
          onClick={() => recommendedLesson && setRoute({ name: 'lesson', lessonId: recommendedLesson.id })}
          className="relative overflow-hidden text-left active:scale-[0.99] transition"
          style={{
            borderRadius: 26,
            padding: '18px 20px',
            background: 'linear-gradient(135deg,#4968F0 0%,#6677F6 100%)',
            minHeight: 164,
            boxShadow: '0 10px 30px rgba(73,104,240,0.28)',
          }}
        >
          {/* Decorative right-side illustration */}
          <div className="absolute right-0 top-0 bottom-0 pointer-events-none" style={{ width: 170 }}>
            {/* Glow window */}
            <div className="absolute" style={{ right: 14, top: 22, width: 76, height: 96, borderRadius: '38px 38px 8px 8px', background: 'linear-gradient(180deg,#FFE9A8 0%,#F7B84B 60%,#FF9A4D 100%)', boxShadow: '0 0 28px rgba(255,200,87,0.45)' }}>
              <div className="absolute inset-1.5 flex items-center justify-center" style={{ borderRadius: '34px 34px 6px 6px', border: '2px solid rgba(255,255,255,0.5)' }}>
                <Cross size={26} color="#FFFFFF" strokeWidth={2.6} />
              </div>
            </div>
            {/* Book */}
            <div className="absolute" style={{ right: 22, bottom: 14, width: 88, height: 46, borderRadius: 6, background: 'linear-gradient(135deg,#2A3F8A,#1E2E66)', transform: 'rotate(-6deg)', boxShadow: '0 6px 14px rgba(0,0,0,0.25)' }}>
              <div className="absolute inset-1.5 flex items-center justify-center" style={{ background: '#F8FAFF', borderRadius: 3 }}>
                <Cross size={14} color="#C49A56" strokeWidth={3} />
              </div>
            </div>
            {/* Clouds */}
            <div className="absolute" style={{ right: 90, top: 14, width: 36, height: 12, borderRadius: 999, background: 'rgba(255,255,255,0.35)' }} />
            <div className="absolute" style={{ right: 110, top: 50, width: 22, height: 8, borderRadius: 999, background: 'rgba(255,255,255,0.28)' }} />
            {/* Sparkles */}
            <Sparkles size={12} className="absolute" style={{ right: 14, top: 8, color: '#FFE17A' }} />
            <Sparkles size={9} className="absolute" style={{ right: 80, top: 80, color: 'rgba(255,255,255,0.7)' }} />
            <Sparkles size={10} className="absolute" style={{ right: 132, bottom: 30, color: 'rgba(255,255,255,0.7)' }} />
          </div>

          {/* Target icon ring */}
          <div className="flex items-start" style={{ gap: 14 }}>
            <div className="flex items-center justify-center flex-shrink-0 relative" style={{ width: 56, height: 56 }}>
              <div className="absolute inset-0 rounded-full" style={{ background: 'rgba(255,255,255,0.18)' }} />
              <div className="absolute inset-2 rounded-full" style={{ background: 'rgba(255,255,255,0.28)' }} />
              <div className="absolute inset-3.5 rounded-full flex items-center justify-center" style={{ background: '#FFFFFF' }}>
                <Star size={20} color="#F7B84B" fill="#F7B84B" strokeWidth={2.4} />
              </div>
            </div>
            <div className="flex-1 min-w-0 relative" style={{ zIndex: 1 }}>
              <p className="text-[12px] font-bold text-white/80 leading-none">今日学习</p>
              <p className="text-[28px] font-black text-white leading-none mt-1.5">{minutesToday} <span className="text-[18px] font-black text-white/85">/ {dailyGoal} 分钟</span></p>
              <div className="overflow-hidden mt-3" style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.32)', maxWidth: 200 }}>
                <div style={{ width: `${Math.max(goalPct * 100, 3)}%`, height: '100%', borderRadius: 999, background: '#FFFFFF' }} />
              </div>
              <p className="text-[11px] text-white/85 mt-2.5 font-bold leading-tight">{goalDone ? '✨ 今日目标已完成，继续保持！' : '继续前进，今天完成一个小目标 ✨'}</p>
            </div>
          </div>
        </button>

        {/* ============ Two Motivation Cards ============ */}
        <div className="grid grid-cols-2" style={{ gap: 10 }}>
          <button
            onClick={() => setRoute({ name: 'weekly' })}
            className="flex items-center text-left active:scale-[0.98] transition"
            style={{ borderRadius: 20, padding: '12px 14px', background: '#FFF3CF', border: '1px solid #FFD983', gap: 10 }}
          >
            <div className="flex items-center justify-center flex-shrink-0" style={{ width: 38, height: 38, borderRadius: 12, background: 'linear-gradient(135deg,#FFC857,#F59E0B)', boxShadow: '0 4px 10px rgba(245,158,11,0.3)' }}>
              <Calendar size={20} color="#FFFFFF" strokeWidth={2.6} fill="rgba(255,255,255,0.15)" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-black text-[#7A4A0F] leading-tight">本周学习进度</p>
              <p className="text-[9px] text-[#9A6B1D] mt-1 leading-none">{fmtDate(weekStart)} - {fmtDate(weekEnd)}</p>
              <p className="text-[10px] font-bold text-[#7A4A0F] mt-1 leading-none">已完成 {lessonsThisWeek.length} / {weeklyTarget} 关</p>
            </div>
            <ChevronRight size={14} className="text-[#B98A35] flex-shrink-0" strokeWidth={2.6} />
          </button>
          <button
            onClick={() => recommendedLesson && setRoute({ name: 'lesson', lessonId: recommendedLesson.id })}
            className="flex items-center text-left active:scale-[0.98] transition"
            style={{ borderRadius: 20, padding: '12px 14px', background: '#FFF1E7', border: '1px solid #FFC89F', gap: 10 }}
          >
            <div className="flex items-center justify-center flex-shrink-0" style={{ width: 38, height: 38, borderRadius: 12, background: 'linear-gradient(135deg,#FF9D5C,#FF6B35)', boxShadow: '0 4px 10px rgba(255,107,53,0.3)' }}>
              <Flame size={20} color="#FFFFFF" strokeWidth={2.6} fill="rgba(255,255,255,0.18)" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-black text-[#7A2E0F] leading-tight">{streakAtRisk ? `别让 ${state.streak.current} 天断了` : '继续昨天的脚步'}</p>
              <p className="text-[9px] text-[#A04A20] mt-1 leading-none">{streakAtRisk ? '今天再学 3 分钟' : '别让学习断掉！'}</p>
              <p className="text-[10px] font-bold text-[#7A2E0F] mt-1 leading-none">今天再学 {dailyGoal} 分钟</p>
            </div>
            <ChevronRight size={14} className="text-[#B95F35] flex-shrink-0" strokeWidth={2.6} />
          </button>
        </div>

        {/* ============ Featured Lesson Card ============ */}
        {recommendedLesson && (
          <button
            onClick={() => setRoute({ name: 'lesson', lessonId: recommendedLesson.id })}
            className="relative overflow-hidden text-left active:scale-[0.99] transition w-full"
            style={{
              borderRadius: 24,
              padding: '16px 18px',
              background: 'linear-gradient(180deg,#0F3F82 0%,#0A2E66 60%,#091F4A 100%)',
              minHeight: 174,
              boxShadow: '0 10px 26px rgba(15,63,130,0.32)',
            }}
          >
            {/* Mountain + night sky illustration */}
            <div className="absolute inset-0 pointer-events-none" aria-hidden>
              {/* Stars */}
              <div className="absolute" style={{ top: 14, left: 60, width: 3, height: 3, borderRadius: 999, background: '#FFFFFF', opacity: 0.9 }} />
              <div className="absolute" style={{ top: 30, left: 130, width: 2, height: 2, borderRadius: 999, background: '#FFFFFF', opacity: 0.8 }} />
              <div className="absolute" style={{ top: 18, right: 70, width: 2, height: 2, borderRadius: 999, background: '#FFFFFF', opacity: 0.7 }} />
              <div className="absolute" style={{ top: 46, right: 30, width: 3, height: 3, borderRadius: 999, background: '#FFE17A', opacity: 0.9 }} />
              <div className="absolute" style={{ top: 64, right: 110, width: 2, height: 2, borderRadius: 999, background: '#FFFFFF', opacity: 0.6 }} />
              {/* Halo around cross */}
              <div className="absolute" style={{ top: 22, right: 70, width: 40, height: 40, borderRadius: 999, background: 'radial-gradient(circle, rgba(255,225,122,0.45) 0%, rgba(255,225,122,0) 65%)' }} />
              {/* Mountain SVG */}
              <svg
                className="absolute right-0 bottom-0"
                width="220"
                height="120"
                viewBox="0 0 220 120"
                fill="none"
                preserveAspectRatio="none"
              >
                <path d="M0 120 L40 70 L70 90 L110 35 L150 75 L185 55 L220 90 L220 120 Z" fill="#0B2A55" />
                <path d="M85 120 L120 50 L140 75 L165 60 L195 95 L220 105 L220 120 Z" fill="#163B7A" opacity="0.85" />
                <path d="M110 35 L115 50 L105 50 Z" fill="#FFFFFF" opacity="0.3" />
              </svg>
              {/* Cross on peak */}
              <div className="absolute flex items-center justify-center" style={{ top: 36, right: 78, width: 18, height: 18 }}>
                <Cross size={16} color="#FFE17A" strokeWidth={3} />
              </div>
              {/* Path */}
              <svg className="absolute right-0 bottom-0" width="220" height="120" viewBox="0 0 220 120" fill="none" preserveAspectRatio="none">
                <path d="M30 118 Q 60 100 80 95 T 105 60" stroke="#3A5DAA" strokeWidth="2" strokeDasharray="3 4" strokeLinecap="round" fill="none" opacity="0.7" />
              </svg>
            </div>

            {/* Content */}
            <div className="relative" style={{ zIndex: 1 }}>
              <div className="inline-flex items-center" style={{ background: 'rgba(255,255,255,0.16)', borderRadius: 999, padding: '4px 10px', gap: 4, backdropFilter: 'blur(4px)' }}>
                <Sparkles size={10} color="#FFE17A" />
                <p className="text-[9px] font-black text-[#FFE17A] leading-none tracking-wide">今日推荐 · {recLevel?.id} {recLevel?.title}</p>
              </div>
              <h2 className="text-[22px] font-black text-white leading-tight mt-3 max-w-[220px]">{recommendedLesson.title}</h2>
              <p className="text-[11px] text-white/75 mt-1.5 font-bold">{recommendedLesson.estimatedMinutes} 分钟 · {recommendedLesson.steps?.length || 5} 步 · +{recommendedLesson.xpReward} XP</p>
              <div
                className="inline-flex items-center mt-3.5"
                style={{ background: '#FFD66B', color: '#12213D', borderRadius: 999, padding: '9px 14px 9px 16px', gap: 6, boxShadow: '0 6px 14px rgba(255,214,107,0.4)' }}
              >
                <span className="text-[13px] font-black">开始今天 {dailyGoal} 分钟</span>
                <ChevronRight size={14} strokeWidth={3} />
              </div>
            </div>
          </button>
        )}

        {/* ============ Stats Row ============ */}
        <div className="grid grid-cols-3" style={{ gap: 10 }}>
          <div className="flex items-center" style={{ background: '#FFFFFF', borderRadius: 18, padding: '12px 12px', gap: 10, boxShadow: '0 4px 12px rgba(20,30,60,0.04)' }}>
            <div className="flex items-center justify-center flex-shrink-0" style={{ width: 34, height: 34, borderRadius: 12, background: '#FFEDE0' }}>
              <Flame size={18} className="text-orange-500" strokeWidth={2.4} fill="#FF7A3D" />
            </div>
            <div className="min-w-0">
              <p className="text-[18px] font-black text-slate-900 leading-none">{state.streak.current}</p>
              <p className="text-[9px] font-bold text-slate-500 mt-1 leading-none">连续天数</p>
            </div>
          </div>
          <button onClick={() => setRoute({ name: 'badges' })} className="flex items-center text-left active:scale-95 transition" style={{ background: '#FFFFFF', borderRadius: 18, padding: '12px 12px', gap: 10, boxShadow: '0 4px 12px rgba(20,30,60,0.04)' }}>
            <div className="flex items-center justify-center flex-shrink-0" style={{ width: 34, height: 34, borderRadius: 12, background: '#FFF6D9' }}>
              <Zap size={18} color="#F7B84B" strokeWidth={2.4} fill="#F7B84B" />
            </div>
            <div className="min-w-0">
              <p className="text-[18px] font-black text-slate-900 leading-none">{state.xp}</p>
              <p className="text-[9px] font-bold text-slate-500 mt-1 leading-none">总 XP</p>
            </div>
          </button>
          <button onClick={() => setRoute({ name: 'badges' })} className="flex items-center text-left active:scale-95 transition" style={{ background: '#FFFFFF', borderRadius: 18, padding: '12px 12px', gap: 10, boxShadow: '0 4px 12px rgba(20,30,60,0.04)' }}>
            <div className="flex items-center justify-center flex-shrink-0" style={{ width: 34, height: 34, borderRadius: 12, background: '#EFE6FF' }}>
              <Trophy size={18} color="#8B5CF6" strokeWidth={2.4} />
            </div>
            <div className="min-w-0">
              <p className="text-[16px] font-black text-slate-900 leading-none">{state.badges.length}<span className="text-[11px] text-slate-400 font-bold"> / {BADGES.length}</span></p>
              <p className="text-[9px] font-bold text-slate-500 mt-1 leading-none">勋章</p>
            </div>
          </button>
        </div>

        {/* ============ Two Feature Cards ============ */}
        <div className="grid grid-cols-2" style={{ gap: 12 }}>
          <button
            onClick={() => setRoute({ name: 'map' })}
            className="relative overflow-hidden text-left active:scale-[0.98] transition"
            style={{ borderRadius: 22, padding: 16, background: 'linear-gradient(135deg,#3F8A55 0%,#5DBB76 100%)', minHeight: 134, color: '#FFFFFF', boxShadow: '0 8px 20px rgba(63,138,85,0.28)' }}
          >
            {/* Path + flag illustration */}
            <div className="absolute pointer-events-none" style={{ right: -6, bottom: -8, width: 110, height: 70 }} aria-hidden>
              <svg width="110" height="70" viewBox="0 0 110 70" fill="none">
                <path d="M0 60 Q 22 50 38 56 T 70 40 T 100 18" stroke="#FFE17A" strokeWidth="3" strokeDasharray="0" strokeLinecap="round" fill="none" opacity="0.85" />
                <circle cx="98" cy="20" r="3" fill="#FFFFFF" />
                <rect x="96" y="6" width="2" height="16" fill="#FFFFFF" />
                <path d="M98 6 L 108 10 L 98 14 Z" fill="#FF6B35" />
              </svg>
            </div>
            <div className="flex items-center justify-center" style={{ width: 32, height: 32, borderRadius: 10, background: 'rgba(255,255,255,0.22)' }}>
              <Map size={18} color="#FFFFFF" strokeWidth={2.4} />
            </div>
            <p className="font-black text-[15px] leading-tight mt-3">信仰成长地图</p>
            <p className="text-[10px] mt-1 opacity-85 font-bold">L0 → L8 进阶</p>
            <div className="flex items-center mt-2" style={{ gap: 4 }}>
              <p className="text-[10px] opacity-75 font-bold">{LEVELS.length} 级 · 进度路线</p>
              <ChevronRight size={11} strokeWidth={3} className="opacity-80" />
            </div>
          </button>
          <button
            onClick={() => setRoute({ name: 'traditions' })}
            className="relative overflow-hidden text-left active:scale-[0.98] transition"
            style={{ borderRadius: 22, padding: 16, background: 'linear-gradient(135deg,#6B5AE6 0%,#9178F8 100%)', minHeight: 134, color: '#FFFFFF', boxShadow: '0 8px 20px rgba(107,90,230,0.28)' }}
          >
            {/* Book + anchor illustration */}
            <div className="absolute pointer-events-none" style={{ right: 8, bottom: 8, width: 78, height: 60 }} aria-hidden>
              <div className="absolute" style={{ right: 4, bottom: 6, width: 70, height: 28, borderRadius: 4, background: 'rgba(255,255,255,0.85)', transform: 'rotate(-4deg)' }}>
                <div className="absolute inset-1" style={{ background: '#EDE6FF', borderRadius: 2 }} />
                <div className="absolute" style={{ left: 34, top: 0, bottom: 0, width: 1.5, background: '#9178F8', opacity: 0.6 }} />
              </div>
              <Anchor size={24} className="absolute" style={{ right: 24, top: 4, color: '#FFFFFF' }} strokeWidth={2.6} />
            </div>
            <div className="flex items-center justify-center" style={{ width: 32, height: 32, borderRadius: 10, background: 'rgba(255,255,255,0.22)' }}>
              <Anchor size={18} color="#FFFFFF" strokeWidth={2.4} />
            </div>
            <p className="font-black text-[15px] leading-tight mt-3">信仰传统路线</p>
            <p className="text-[10px] mt-1 opacity-85 font-bold">共同核心 + 宗派视角</p>
            <div className="flex items-center mt-2" style={{ gap: 4 }}>
              <p className="text-[10px] opacity-75 font-bold">{TRADITIONS.length} 个传统</p>
              <ChevronRight size={11} strokeWidth={3} className="opacity-80" />
            </div>
          </button>
        </div>

        {/* ============ Tool Shortcuts ============ */}
        <div className="grid grid-cols-4" style={{ background: '#FFFFFF', borderRadius: 18, padding: '14px 6px', gap: 4, boxShadow: '0 4px 12px rgba(20,30,60,0.04)' }}>
          {[
            { label: '宗派比较', icon: Layers, color: '#2F67D8', bg: '#E4EDFC', onClick: () => setRoute({ name: 'topics' }) },
            { label: '复习中心', icon: Brain, color: '#3FA76D', bg: '#E0F4E9', onClick: () => setRoute({ name: 'review' }) },
            { label: '灵修日志', icon: Heart, color: '#EF5F83', bg: '#FCE4EC', onClick: () => setRoute({ name: 'journal' }), badge: journalCount || undefined },
            { label: '神学词典', icon: BookOpen, color: '#E59B22', bg: '#FCEFD6', onClick: () => setRoute({ name: 'glossary' }) },
          ].map((q: any) => (
            <button key={q.label} onClick={q.onClick} className="flex flex-col items-center text-center active:scale-95 transition relative" style={{ padding: '6px 4px' }}>
              {q.badge && <span className="absolute text-[9px] font-black text-white rounded-full leading-none flex items-center justify-center" style={{ top: 0, right: 8, background: '#8B5CF6', width: 16, height: 16, boxShadow: '0 2px 4px rgba(139,92,246,0.4)' }}>{q.badge}</span>}
              <div className="flex items-center justify-center" style={{ width: 42, height: 42, borderRadius: 14, background: q.bg }}>
                <q.icon size={20} color={q.color} strokeWidth={2.4} />
              </div>
              <p className="text-[10px] font-bold mt-1.5 leading-none" style={{ color: '#12213D' }}>{q.label}</p>
            </button>
          ))}
        </div>

        {/* ============ Life Tree Preview ============ */}
        <section style={{ background: '#FFFFFF', borderRadius: 22, padding: '14px 14px 16px', boxShadow: '0 4px 12px rgba(20,30,60,0.04)' }} className="relative overflow-hidden">
          {/* Decorative plant branch right-bottom */}
          <div className="absolute pointer-events-none" style={{ right: -6, bottom: 6, width: 84, height: 96 }} aria-hidden>
            <svg width="84" height="96" viewBox="0 0 84 96" fill="none">
              <path d="M40 96 Q 40 60 50 30 Q 56 14 70 6" stroke="#4FA968" strokeWidth="3" strokeLinecap="round" fill="none" />
              <ellipse cx="58" cy="22" rx="11" ry="6" fill="#86D89A" transform="rotate(-25 58 22)" />
              <ellipse cx="48" cy="42" rx="10" ry="5.5" fill="#A8E2B5" transform="rotate(20 48 42)" />
              <ellipse cx="64" cy="46" rx="9" ry="5" fill="#5EBF77" transform="rotate(-15 64 46)" />
              <ellipse cx="42" cy="60" rx="9" ry="5" fill="#86D89A" transform="rotate(-10 42 60)" />
              <ellipse cx="56" cy="72" rx="8" ry="4.5" fill="#A8E2B5" transform="rotate(25 56 72)" />
            </svg>
          </div>

          <div className="flex items-center justify-between mb-3 relative" style={{ zIndex: 1 }}>
            <div>
              <h3 className="text-[15px] font-black text-slate-900 leading-none">生命树</h3>
              <p className="text-[10px] text-slate-400 font-bold mt-1.5 leading-none">9 级 · 进度地图</p>
            </div>
            <button onClick={() => setRoute({ name: 'map' })} className="text-[11px] text-[#3157E8] font-bold flex items-center active:scale-95 transition">查看详情<ChevronRight size={12} strokeWidth={2.6} /></button>
          </div>

          {/* Two-row horizontal step path */}
          <div className="relative" style={{ zIndex: 1 }}>
            {[0, 5].map(rowStart => (
              <div key={rowStart} className="grid grid-cols-5 relative" style={{ marginBottom: rowStart === 0 ? 14 : 0 }}>
                {/* Connector line */}
                <div className="absolute pointer-events-none" style={{ top: 22, left: '10%', right: '10%', height: 2, background: '#E5E7EB', borderRadius: 999 }} />
                {LEVELS.slice(rowStart, rowStart + 5).map(lvl => {
                  const prog = levelProgress(lvl.id, state.progress);
                  const lock = isLevelUnlocked(lvl.id, state.progress);
                  const Icon = lvl.icon;
                  const completed = prog.ratio >= 1;
                  const inProgress = prog.ratio > 0 && prog.ratio < 1;
                  const isLocked = !lock.unlocked;
                  let nodeColor = '#CBD5E1';
                  let bgColor = '#F4F5F8';
                  if (completed) { nodeColor = '#8B5CF6'; bgColor = '#EFE6FF'; }
                  else if (inProgress) { nodeColor = '#F7B84B'; bgColor = '#FFF6D9'; }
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
                        style={{ width: 44, height: 44, borderRadius: '50%', background: bgColor, border: `2px solid ${nodeColor === '#CBD5E1' ? '#E5E7EB' : nodeColor}` }}
                      >
                        {isLocked ? <Lock size={16} color="#9CA3AF" strokeWidth={2.4} /> : <Icon size={18} color={nodeColor} strokeWidth={2.4} />}
                        {(completed || inProgress) && (
                          <span className="absolute -top-1 -right-1 flex items-center justify-center" style={{ width: 14, height: 14, borderRadius: 999, background: completed ? '#FFC857' : '#FFC857', border: '2px solid #FFFFFF' }}>
                            <Star size={6} color="#FFFFFF" fill="#FFFFFF" strokeWidth={0} />
                          </span>
                        )}
                      </div>
                      <p className="text-[9px] font-black mt-1.5 leading-none" style={{ color: isLocked ? '#94A3B8' : '#12213D' }}>{lvl.id} {lvl.title}</p>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Legend */}
          <div className="flex items-center justify-around mt-4 pt-3 relative" style={{ borderTop: '1px solid #F1F3F8', zIndex: 1 }}>
            <span className="flex items-center text-[10px] font-bold text-slate-500"><span className="w-2 h-2 rounded-full mr-1.5" style={{ background: '#22C55E' }} />已完成</span>
            <span className="flex items-center text-[10px] font-bold text-slate-500"><span className="w-2 h-2 rounded-full mr-1.5" style={{ background: '#F7B84B' }} />进行中</span>
            <span className="flex items-center text-[10px] font-bold text-slate-500"><Lock size={10} className="text-slate-400 mr-1" />未解锁</span>
          </div>
        </section>
      </div>

      {/* Goal-setting bottom sheet */}
      {goalSettingOpen && (
        <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in max-w-md mx-auto" onClick={() => setGoalSettingOpen(false)}>
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl animate-slide-up" onClick={(e) => e.stopPropagation()} style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-[16px] font-bold text-slate-900">设定每日目标</h3>
              <button onClick={() => setGoalSettingOpen(false)} className="p-1 text-slate-400"><X size={16} /></button>
            </div>
            <p className="text-[11px] text-slate-500 mb-5">小而稳，胜过大而稀。可以随时调整。</p>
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
                    style={{ background: active ? '#3157E8' : '#FFFFFF', borderColor: active ? '#3157E8' : '#E5E7EB', color: active ? '#FFFFFF' : '#1F2937' }}
                  >
                    <div>
                      <p className="text-[13px] font-black">{opt.value} 分钟 · {opt.label}</p>
                      <p className="text-[10px] mt-0.5" style={{ opacity: active ? 0.7 : 0.55 }}>{opt.desc}</p>
                    </div>
                    {active && <Check size={16} strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* removed legacy content (replaced by new design above) */}
      <div style={{ display: 'none' }}>
        {/* Daily goal — always visible */}
        <section
          className="rounded-2xl p-3.5 flex items-center transition-all"
          style={{
            background: goalDone ? '#ECFDF5' : '#FFFFFF',
            border: `1px solid ${goalDone ? '#A7F3D0' : '#E5E7EB'}`,
            gap: 12,
          }}
        >
          <div
            className="flex items-center justify-center rounded-full flex-shrink-0"
            style={{
              width: 40,
              height: 40,
              background: goalDone ? '#10B981' : '#04285F',
            }}
          >
            {goalDone ? <Check size={20} color="#FFFFFF" strokeWidth={3} /> : <Target size={20} color="#FFFFFF" strokeWidth={2.4} />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-1">
              <p className="text-[12px] font-black uppercase tracking-widest" style={{ color: goalDone ? '#065F46' : '#04285F' }}>
                {goalDone ? '今日目标已达成' : '今日目标'}
              </p>
              <span className="text-[11px] font-black" style={{ color: goalDone ? '#10B981' : '#04285F' }}>{minutesToday} / {dailyGoal} 分钟</span>
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${Math.max(goalPct * 100, 2)}%`, background: goalDone ? '#10B981' : '#04285F' }}
              />
            </div>
          </div>
          <button onClick={() => setGoalSettingOpen(true)} className="p-2 -mr-1 rounded-full hover:bg-slate-50 transition flex-shrink-0">
            <Activity size={14} className="text-slate-400" />
          </button>
        </section>

        {/* Goal setting bottom-sheet */}
        {goalSettingOpen && (
          <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in max-w-md mx-auto" onClick={() => setGoalSettingOpen(false)}>
            <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl animate-slide-up" onClick={(e) => e.stopPropagation()} style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>
              <div className="flex items-center justify-between mb-1">
                <h3 className="text-[16px] font-bold text-slate-900">设定每日目标</h3>
                <button onClick={() => setGoalSettingOpen(false)} className="p-1 text-slate-400"><X size={16} /></button>
              </div>
              <p className="text-[11px] text-slate-500 mb-5">小而稳，胜过大而稀。可以随时调整。</p>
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
                      style={{
                        background: active ? '#04285F' : '#FFFFFF',
                        borderColor: active ? '#04285F' : '#E5E7EB',
                        color: active ? '#FFFFFF' : '#1F2937',
                      }}
                    >
                      <div>
                        <p className="text-[13px] font-black">{opt.value} 分钟 · {opt.label}</p>
                        <p className="text-[10px] mt-0.5" style={{ opacity: active ? 0.7 : 0.55 }}>{opt.desc}</p>
                      </div>
                      {active && <Check size={16} strokeWidth={3} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Weekly recap banner */}
        {weeklyBannerVisible && (
          <section className="rounded-2xl p-4 flex items-center animate-fade-in" style={{ background: 'linear-gradient(135deg,#FEF3C7 0%,#FDE68A 100%)', border: '1px solid #FCD34D', gap: 12 }}>
            <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 40, height: 40, background: '#D97706' }}>
              <Calendar size={20} color="#FFFFFF" strokeWidth={2.4} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-extrabold text-amber-900 leading-tight">📊 本周回顾就绪</p>
              <p className="text-[11px] text-amber-800 mt-0.5">{fmtDate(weekStart)} – {fmtDate(weekEnd)} · 本周完成 {lessonsThisWeek.length} 关</p>
            </div>
            <button onClick={() => setRoute({ name: 'weekly' })} className="bg-amber-700 text-white rounded-full px-3.5 py-2 text-[11px] font-black active:scale-95 transition flex-shrink-0">查看</button>
          </section>
        )}

        {/* Streak reminder — only when at risk */}
        {streakAtRisk && (
          <section className="rounded-2xl p-4 flex items-center animate-fade-in" style={{ background: 'linear-gradient(135deg,#FFF7ED 0%,#FFEDD5 100%)', border: '1px solid #FED7AA', gap: 12 }}>
            <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 40, height: 40, background: '#FB923C' }}>
              <Flame size={20} color="#FFFFFF" strokeWidth={2.4} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-extrabold text-orange-900 leading-tight">别让 {state.streak.current} 天连续断了</p>
              <p className="text-[11px] text-orange-700 mt-0.5">今天 3 分钟，巩固一下你的脚步</p>
            </div>
            {recommendedLesson && (
              <button onClick={() => setRoute({ name: 'lesson', lessonId: recommendedLesson.id })} className="bg-orange-500 text-white rounded-full px-3.5 py-2 text-[11px] font-black active:scale-95 transition flex-shrink-0">立即学习</button>
            )}
          </section>
        )}

        {/* Hero — recommended next lesson */}
        <section className="relative overflow-hidden rounded-3xl text-white" style={{ background: 'linear-gradient(135deg,#04285F 0%,#0A3878 50%,#0F4690 100%)' }}>
          <div className="absolute right-0 top-0 bottom-0 w-32 opacity-20 pointer-events-none" style={{ backgroundImage: `url(${STOCK_STUDY_BG})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          <div className="relative p-5">
            <div className="flex items-center mb-1.5" style={{ gap: 6 }}>
              <Sparkles size={14} className="text-[#E8C98C]" />
              <p className="text-[10px] font-black tracking-widest text-[#E8C98C] uppercase">{recommendedLesson ? `今日推荐 · ${recLevel?.id} ${recLevel?.title}` : '所有课程完成 · 等待新内容'}</p>
            </div>
            <h2 className="text-[20px] font-black leading-tight">{recommendedLesson?.title || '🎉 你已学完所有可玩内容'}</h2>
            <p className="text-[12px] text-white/70 mt-1.5">3 分钟 · 5 步 · +{recommendedLesson?.xpReward || 20} XP</p>
            {recommendedLesson && (
              <button
                onClick={() => setRoute({ name: 'lesson', lessonId: recommendedLesson.id })}
                className="mt-4 inline-flex items-center bg-[#E8C98C] text-[#04285F] rounded-full font-bold active:scale-95 transition"
                style={{ height: 36, paddingLeft: 16, paddingRight: 14, fontSize: 13, gap: 4 }}
              >
                开始今日 3 分钟<ChevronRight size={14} strokeWidth={2.6} />
              </button>
            )}
          </div>
        </section>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm">
            <Flame size={16} className="text-orange-500 mb-1" />
            <p className="text-[18px] font-black text-slate-900 leading-none">{state.streak.current}</p>
            <p className="text-[10px] text-slate-500 font-bold mt-1">连续天数</p>
          </div>
          <button onClick={() => setRoute({ name: 'badges' })} className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm text-left active:scale-95 transition">
            <Zap size={16} className="text-amber-500 mb-1" />
            <p className="text-[18px] font-black text-slate-900 leading-none">{state.xp}</p>
            <p className="text-[10px] text-slate-500 font-bold mt-1">{currentTier.title}</p>
          </button>
          <button onClick={() => setRoute({ name: 'badges' })} className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm text-left active:scale-95 transition">
            <Trophy size={16} className="text-rose-500 mb-1" />
            <p className="text-[18px] font-black text-slate-900 leading-none">{state.badges.length}<span className="text-[11px] text-slate-400 font-bold">/{BADGES.length}</span></p>
            <p className="text-[10px] text-slate-500 font-bold mt-1">勋章</p>
          </button>
        </div>

        {/* Two main boards */}
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => setRoute({ name: 'map' })} className="rounded-2xl p-4 text-left active:scale-[0.98] transition relative overflow-hidden" style={{ background: 'linear-gradient(135deg,#1F4530 0%,#3D6648 100%)', color: '#FFFFFF', minHeight: 130 }}>
            <Map size={20} className="mb-2" />
            <p className="font-black text-[14px] leading-tight">信仰成长地图</p>
            <p className="text-[10px] mt-1 opacity-80">L0 → L8 进阶</p>
            <p className="text-[10px] opacity-60 mt-2">{LEVELS.length} 级 · {LESSONS.filter(l => l.levelId).length} 关</p>
          </button>
          <button onClick={() => setRoute({ name: 'traditions' })} className="rounded-2xl p-4 text-left active:scale-[0.98] transition relative overflow-hidden" style={{ background: 'linear-gradient(135deg,#1B3A6B 0%,#3E5F8C 100%)', color: '#FFFFFF', minHeight: 130 }}>
            <Anchor size={20} className="mb-2" />
            <p className="font-black text-[14px] leading-tight">信仰传统路线</p>
            <p className="text-[10px] mt-1 opacity-80">共同核心 + 宗派视角</p>
            <p className="text-[10px] opacity-60 mt-2">{TRADITIONS.length} 个传统</p>
          </button>
        </div>

        {/* Quick actions */}
        <div className="grid grid-cols-4 gap-2">
          {[
            { label: '宗派比较', icon: Layers, onClick: () => setRoute({ name: 'topics' }) },
            { label: '复习中心', icon: Brain, onClick: () => setRoute({ name: 'review' }) },
            { label: '灵修日志', icon: Heart, onClick: () => setRoute({ name: 'journal' }), badge: state.journal.length || undefined },
            { label: '神学词典', icon: BookOpen, onClick: () => setRoute({ name: 'glossary' }) },
          ].map((q: any) => (
            <button key={q.label} onClick={q.onClick} className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm flex flex-col items-center text-center active:scale-95 transition relative">
              {q.badge && <span className="absolute top-1.5 right-1.5 text-[8px] font-black bg-[#E8C98C] text-[#04285F] rounded-full px-1.5 py-0.5 leading-none">{q.badge}</span>}
              <q.icon size={18} className="text-[#04285F] mb-1" />
              <p className="text-[10px] font-bold text-slate-800">{q.label}</p>
            </button>
          ))}
        </div>

        {/* 生命树 · 9 级一眼可见，圆环进度 */}
        <section>
          <div className="flex items-center justify-between mb-2.5">
            <div>
              <h3 className="text-[15px] font-bold text-slate-900">生命树</h3>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">9 级 · 进度地图</p>
            </div>
            <button onClick={() => setRoute({ name: 'map' })} className="text-[11px] text-[#04285F] font-bold flex items-center">查看详情 <ChevronRight size={12} /></button>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm">
            <div className="grid grid-cols-3" style={{ gap: 14 }}>
              {LEVELS.map(lvl => {
                const prog = levelProgress(lvl.id, state.progress);
                const lock = isLevelUnlocked(lvl.id, state.progress);
                const Icon = lvl.icon;
                const completed = prog.ratio >= 1;
                const inProgress = prog.ratio > 0 && prog.ratio < 1;
                return (
                  <button
                    key={lvl.id}
                    onClick={() => lock.unlocked && setRoute({ name: 'levelDetail', levelId: lvl.id })}
                    disabled={!lock.unlocked}
                    className="flex flex-col items-center text-center active:scale-95 transition disabled:cursor-not-allowed"
                  >
                    {/* Conic-gradient ring shows level progress */}
                    <div
                      className="relative flex items-center justify-center"
                      style={{
                        width: 56,
                        height: 56,
                        borderRadius: '50%',
                        background: lock.unlocked
                          ? `conic-gradient(${lvl.titleColor} ${Math.max(prog.ratio * 360, 4)}deg, #E5E7EB 0)`
                          : '#E5E7EB',
                        padding: 3,
                      }}
                    >
                      <div
                        className="flex items-center justify-center relative"
                        style={{
                          width: '100%',
                          height: '100%',
                          borderRadius: '50%',
                          background: lock.unlocked ? lvl.baseColor : '#F4F5F8',
                        }}
                      >
                        {lock.unlocked
                          ? <Icon size={22} color={lvl.titleColor} strokeWidth={2.4} />
                          : <Lock size={18} color="#9CA3AF" />
                        }
                        {completed && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center">
                            <Check size={9} color="#FFFFFF" strokeWidth={4} />
                          </span>
                        )}
                        {inProgress && (
                          <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-amber-400 border-2 border-white flex items-center justify-center">
                            <span className="text-[8px] font-black text-white">{Math.round(prog.ratio * 100)}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-[10px] font-black mt-2 leading-tight" style={{ color: lock.unlocked ? lvl.titleColor : '#9CA3AF' }}>{lvl.id}</p>
                    <p className="text-[9px] font-bold leading-tight mt-0.5 max-w-[80px] truncate" style={{ color: lock.unlocked ? lvl.subColor : '#9CA3AF' }}>{lvl.title}</p>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-around text-[10px] text-slate-500 font-bold">
              <span className="flex items-center"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 mr-1.5" />已完成</span>
              <span className="flex items-center"><span className="w-2.5 h-2.5 rounded-full bg-amber-400 mr-1.5" />进行中</span>
              <span className="flex items-center"><Lock size={11} className="text-slate-400 mr-1" />未解锁</span>
            </div>
          </div>
        </section>
      </div>
    </>
  );
};

export default HomeView;
