import React from 'react';
import { LEVELS, LESSONS } from '../constants';
import { isLevelUnlocked, levelProgress } from '../helpers';
import { ChevronLeft, BookOpen, Sparkles, Zap, Lock, Star, ChevronRight, X } from 'lucide-react';
import { usePT } from '../ptContext';

const MapView: React.FC = () => {
  const { state, setRoute, recommendedLesson, lifeTreeGuideOpen, setLifeTreeGuideOpen } = usePT();
  const totalLevels = LEVELS.length;
  const playableLessons = LESSONS.filter(l => l.steps);
  const totalLessons = playableLessons.length;
  const completedLessons = playableLessons.filter(l => state.progress[l.id]).length;
  const completionPct = totalLessons ? Math.round((completedLessons / totalLessons) * 100) : 0;

  const currentPathLvl = (() => {
    for (const lvl of LEVELS) {
      const lk = isLevelUnlocked(lvl.id, state.progress);
      if (!lk.unlocked) continue;
      const p = levelProgress(lvl.id, state.progress);
      if (p.ratio < 1) return lvl;
    }
    return LEVELS[LEVELS.length - 1];
  })();

  const continueLearn = () => {
    if (recommendedLesson) {
      setRoute({ name: 'lesson', lessonId: recommendedLesson.id });
    } else {
      setRoute({ name: 'levelDetail', levelId: currentPathLvl.id });
    }
  };

  // Node coordinates as % within the tree-map container (x,y in 0–100 space)
  const NODE_POS: Record<string, { x: number; y: number }> = {
    L0: { x: 50, y: 90 },
    L1: { x: 50, y: 73 },
    L2: { x: 20, y: 60 },
    L3: { x: 80, y: 60 },
    L4: { x: 22, y: 45 },
    L5: { x: 78, y: 45 },
    L6: { x: 24, y: 28 },
    L7: { x: 76, y: 28 },
    L8: { x: 50, y: 12 },
  };

  return (
    <>
      {/* Custom header */}
      <div
        className="flex items-center sticky top-0 z-30 px-4"
        style={{
          paddingTop: 'var(--safe-top)',
          height: 'calc(var(--safe-top) + 60px)',
          background: 'linear-gradient(180deg, rgb(var(--bg-blue-100) / .96) 0%, rgb(var(--bg-blue-100) / .78) 60%, rgb(var(--bg-blue-100) / 0) 100%)',
          gap: 10,
        }}
      >
        <button
          onClick={() => setRoute({ name: 'home' })}
          className="tap rounded-2xl bg-white flex items-center justify-center active:scale-95 transition flex-shrink-0"
          style={{ width: 40, height: 40, boxShadow: '0 4px 10px rgb(var(--c-slate-900) / .08)' }}
          aria-label="返回"
        >
          <ChevronLeft size={20} className="text-slate-700" strokeWidth={2.6} />
        </button>
        <div className="flex-1 min-w-0 text-center">
          <h1 className="text-[18px] font-black text-slate-900 leading-none">生命树</h1>
          <p className="text-[12px] text-slate-500 font-bold tracking-widest mt-1">{totalLevels} 级 · 进度地图</p>
        </div>
        <button
          onClick={() => setLifeTreeGuideOpen(true)}
          className="flex items-center bg-white active:scale-95 transition flex-shrink-0"
          style={{ height: 44, borderRadius: 999, paddingLeft: 12, paddingRight: 14, gap: 6, boxShadow: '0 4px 10px rgb(var(--c-slate-900) / .08)' }}
        >
          <BookOpen size={14} color="rgb(var(--fg-navy-950))" strokeWidth={2.6} />
          <span className="text-[12px] font-extrabold text-slate-900 leading-none">学习指引</span>
        </button>
      </div>

      {/* Illustrated tree image as full-bleed background */}
      <div
        className="relative"
        style={{
          backgroundImage: "url('/life-tree-bg.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center top',
          backgroundRepeat: 'no-repeat',
          backgroundColor: 'rgb(var(--bg-sky-100))',
          paddingBottom: 200,
          minHeight: 'calc(100vh - 80px)',
        }}
      >
        {/* Summary glass card (3 columns) */}
        <div className="relative px-4 pt-2 z-10">
          <div
            className="grid grid-cols-3 rounded-3xl"
            style={{
              background: 'rgb(var(--bg-white) / .9)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              boxShadow: '0 10px 24px rgb(var(--c-navy-950) / .1)',
              padding: '12px 10px',
              gap: 6,
            }}
          >
            <div className="flex items-center min-w-0" style={{ gap: 8 }}>
              <div className="flex items-center justify-center flex-shrink-0 rounded-full" style={{ width: 32, height: 32, background: 'rgb(var(--bg-amber-100))' }}>
                <Sparkles size={16} color="rgb(var(--fg-amber-400))" strokeWidth={2.4} fill="rgb(var(--fg-amber-400))" />
              </div>
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-slate-500 leading-none">当前路径</p>
                <p className="text-[12px] font-black leading-tight mt-1 truncate" style={{ color: 'rgb(var(--fg-amber-700))' }}>{currentPathLvl.id} {currentPathLvl.title}</p>
              </div>
            </div>
            <div className="flex flex-col justify-center px-1 min-w-0">
              <p className="text-[12px] font-bold text-slate-500 leading-none text-center">完成进度</p>
              <p className="text-[17px] font-black text-slate-900 leading-none mt-1 text-center">{completionPct}%</p>
              <div className="h-1 rounded-full mt-1.5 overflow-hidden" style={{ background: 'rgb(var(--bg-slate-200))' }}>
                <div className="h-full rounded-full" style={{ width: `${Math.max(completionPct, 2)}%`, background: 'rgb(var(--bg-amber-400))' }} />
              </div>
            </div>
            <div className="flex items-center min-w-0" style={{ gap: 8 }}>
              <div className="flex items-center justify-center flex-shrink-0 rounded-full" style={{ width: 32, height: 32, background: 'rgb(var(--bg-orange-100))' }}>
                <Zap size={16} color="rgb(var(--fg-amber-400))" strokeWidth={2.4} fill="rgb(var(--fg-amber-400))" />
              </div>
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-slate-500 leading-none">总 XP 获得</p>
                <p className="text-[13px] font-black text-slate-900 leading-tight mt-1">{state.xp} <span className="text-[12px] text-slate-500 font-bold">XP</span></p>
              </div>
            </div>
          </div>
        </div>

        {/* Tree map – nodes overlaid on the image */}
        <div className="relative px-2 mt-4 z-[1]">
          <div className="relative mx-auto" style={{ maxWidth: 380, height: 560 }}>
            {/* Dotted connector path between nodes */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden
            >
              <g
                stroke="rgb(var(--fg-white))"
                strokeWidth="0.7"
                strokeLinecap="round"
                strokeDasharray="0.6 2.8"
                fill="none"
                opacity="0.9"
                vectorEffect="non-scaling-stroke"
                style={{ filter: 'drop-shadow(0 1px 1.5px rgb(var(--c-navy-950) / .25))' }}
              >
                {/* L0 → L1 */}
                <path d="M50 90 L50 73" />
                {/* L1 → L2 (left) */}
                <path d="M50 73 Q 34 67 20 60" />
                {/* L1 → L3 (right) */}
                <path d="M50 73 Q 66 67 80 60" />
                {/* L2 → L4 */}
                <path d="M20 60 Q 20 52 22 45" />
                {/* L3 → L5 */}
                <path d="M80 60 Q 80 52 78 45" />
                {/* L4 → L6 */}
                <path d="M22 45 Q 22 36 24 28" />
                {/* L5 → L7 */}
                <path d="M78 45 Q 78 36 76 28" />
                {/* L6 → L8 */}
                <path d="M24 28 Q 36 19 50 12" />
                {/* L7 → L8 */}
                <path d="M76 28 Q 64 19 50 12" />
              </g>
            </svg>

            {/* Level nodes */}
            {LEVELS.map(lvl => {
              const pos = NODE_POS[lvl.id];
              if (!pos) return null;
              const prog = levelProgress(lvl.id, state.progress);
              const lock = isLevelUnlocked(lvl.id, state.progress);
              const completed = prog.ratio >= 1;
              const isCurrent = lvl.id === currentPathLvl.id;
              const isLocked = !lock.unlocked;
              const isInProgress = !completed && lock.unlocked && isCurrent;
              const isAvailable = !completed && lock.unlocked && !isCurrent;

              const Icon = lvl.icon;
              const big = isInProgress || completed;
              const nodeSize = big ? 72 : 58;

              const nodeBg = completed
                ? 'linear-gradient(135deg, rgb(var(--bg-violet-400)) 0%, rgb(var(--bg-violet-600)) 100%)'
                : isInProgress
                ? 'linear-gradient(135deg, rgb(var(--bg-amber-300)) 0%, rgb(var(--bg-amber-500)) 100%)'
                : isAvailable
                ? 'linear-gradient(135deg, rgb(var(--bg-plum-200)) 0%, rgb(var(--bg-indigo-300)) 100%)'
                : 'linear-gradient(135deg, rgb(var(--bg-slate-200)) 0%, rgb(var(--bg-slate-300)) 100%)';

              const haloShadow = completed
                ? '0 12px 28px rgb(var(--c-violet-600) / .45)'
                : isInProgress
                ? '0 12px 28px rgb(var(--c-amber-500) / .5)'
                : isAvailable
                ? '0 10px 22px rgb(var(--c-violet-500) / .22)'
                : '0 8px 18px rgb(var(--c-slate-900) / .18)';

              const labelBg = completed
                ? 'rgb(var(--bg-purple-100) / .96)'
                : isInProgress
                ? 'rgb(var(--bg-orange-100) / .96)'
                : 'rgb(var(--bg-white) / .94)';
              const labelColor = completed
                ? 'rgb(var(--fg-violet-800))'
                : isInProgress
                ? 'rgb(var(--fg-amber-800))'
                : 'rgb(var(--fg-slate-700))';

              const showCount = (completed || isInProgress) && prog.total > 0;
              const countColor = completed ? 'rgb(var(--bg-violet-600))' : 'rgb(var(--bg-amber-700))';

              return (
                <button
                  key={lvl.id}
                  onClick={() => lock.unlocked && setRoute({ name: 'levelDetail', levelId: lvl.id })}
                  disabled={!lock.unlocked}
                  className="absolute flex flex-col items-center active:scale-95 transition disabled:cursor-not-allowed"
                  style={{
                    left: `${pos.x}%`,
                    top: `${pos.y}%`,
                    transform: 'translate(-50%, -50%)',
                    zIndex: isInProgress ? 6 : completed ? 5 : 3,
                  }}
                  aria-label={`${lvl.id} ${lvl.title}`}
                >
                  <div className="relative">
                    <div
                      className="rounded-full flex flex-col items-center justify-center"
                      style={{
                        width: nodeSize,
                        height: nodeSize,
                        background: nodeBg,
                        boxShadow: `0 0 0 4px rgb(var(--c-white) / .95), ${haloShadow}`,
                        gap: isLocked ? 1 : 0,
                      }}
                    >
                      {isLocked ? (
                        <>
                          <span
                            className="font-black leading-none"
                            style={{ fontSize: 12, color: 'rgb(var(--fg-slate-600))', marginTop: 2 }}
                          >
                            {lvl.id}
                          </span>
                          <Lock size={16} color="rgb(var(--fg-stone-600))" strokeWidth={2.6} />
                        </>
                      ) : (
                        <Icon size={Math.round(nodeSize * 0.42)} color="rgb(var(--fg-white))" strokeWidth={2.4} />
                      )}
                    </div>
                    {/* "Lx" badge for unlocked nodes (top-left) */}
                    {!isLocked && (
                      <div
                        className="absolute rounded-full flex items-center justify-center font-black"
                        style={{
                          top: -6,
                          left: -8,
                          background: 'rgb(var(--bg-white))',
                          color: completed ? 'rgb(var(--fg-violet-600))' : isInProgress ? 'rgb(var(--fg-amber-700))' : 'rgb(var(--fg-violet-800))',
                          minWidth: 24,
                          height: 20,
                          padding: '0 6px',
                          fontSize: 12,
                          boxShadow: '0 2px 6px rgb(var(--c-slate-900) / .14)',
                        }}
                      >
                        {lvl.id}
                      </div>
                    )}
                    {/* Lesson count badge (top-right) for active/completed */}
                    {showCount && (
                      <div
                        className="absolute rounded-full flex items-center justify-center text-white font-black"
                        style={{
                          top: -6,
                          right: -8,
                          background: countColor,
                          minWidth: 24,
                          height: 24,
                          padding: '0 7px',
                          fontSize: 12,
                          boxShadow: '0 2px 6px rgba(0,0,0,0.22)',
                        }}
                      >
                        {prog.total}
                      </div>
                    )}
                    {/* Star badge for completed levels (bottom-left) */}
                    {completed && (
                      <div
                        className="absolute rounded-full flex items-center justify-center"
                        style={{
                          bottom: -4,
                          left: -4,
                          background: 'rgb(var(--bg-violet-400))',
                          width: 22,
                          height: 22,
                          boxShadow: '0 0 0 2px rgb(var(--c-white))',
                        }}
                      >
                        <Star size={12} color="rgb(var(--fg-white))" fill="rgb(var(--fg-white))" strokeWidth={0} />
                      </div>
                    )}
                  </div>
                  <div
                    className="rounded-full font-extrabold whitespace-nowrap"
                    style={{
                      background: labelBg,
                      color: labelColor,
                      padding: '3px 10px',
                      fontSize: 12,
                      marginTop: 8,
                      boxShadow: '0 2px 8px rgb(var(--c-slate-900) / .14)',
                      backdropFilter: 'blur(4px)',
                      WebkitBackdropFilter: 'blur(4px)',
                    }}
                  >
                    {lvl.title}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Floating legend + sticky CTA */}
      <div
        className="fixed left-0 right-0 z-30 max-w-md mx-auto px-4"
        style={{ bottom: 0, paddingBottom: 'max(env(safe-area-inset-bottom, 12px), 12px)' }}
      >
        <div
          className="rounded-2xl flex items-center justify-around mb-2.5"
          style={{
            background: 'rgb(var(--bg-white) / .92)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            boxShadow: '0 6px 18px rgb(var(--c-navy-950) / .08)',
            padding: '9px 12px',
          }}
        >
          {[
            { label: '已完成', color: 'rgb(var(--fg-violet-500))' },
            { label: '进行中', color: 'rgb(var(--fg-amber-400))' },
            { label: '未解锁', color: 'rgb(var(--fg-slate-300))' },
          ].map(item => (
            <div key={item.label} className="flex items-center" style={{ gap: 6 }}>
              <span className="rounded-full" style={{ width: 10, height: 10, background: item.color }} />
              <span className="text-[12px] font-bold text-slate-700">{item.label}</span>
            </div>
          ))}
        </div>

        <button
          onClick={continueLearn}
          className="keep-colors w-full active:scale-[0.98] transition flex items-center justify-center"
          style={{
            borderRadius: 999,
            height: 60,
            background: 'linear-gradient(135deg, rgb(var(--bg-amber-300)) 0%, rgb(var(--bg-amber-500)) 100%)',
            boxShadow: '0 10px 24px rgb(var(--c-amber-500) / .42)',
            gap: 8,
          }}
        >
          <span className="text-[16px] font-black text-white">继续学习 {currentPathLvl.id}</span>
          <ChevronRight size={18} color="rgb(var(--fg-white))" strokeWidth={3} />
        </button>
      </div>

      {/* Learning guide modal */}
      {lifeTreeGuideOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end max-w-md mx-auto"
          style={{ background: 'rgb(var(--bg-slate-900) / .5)', backdropFilter: 'blur(4px)' }}
          onClick={() => setLifeTreeGuideOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl"
            style={{ maxHeight: '78vh', overflowY: 'auto', paddingBottom: 'max(env(safe-area-inset-bottom, 16px), 16px)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 pt-5 pb-3 sticky top-0 bg-white">
              <div>
                <h2 className="text-[18px] font-black text-slate-900 leading-none">学习指引</h2>
                <p className="text-[12px] text-slate-500 font-bold mt-1">L0 → L8 · 一条循序渐进的成长路径</p>
              </div>
              <button aria-label="关闭" onClick={() => setLifeTreeGuideOpen(false)} className="tap rounded-full bg-slate-100 active:scale-95 transition" style={{ padding: 6 }}>
                <X size={16} className="text-slate-700" />
              </button>
            </div>
            <div className="px-5 pb-4 space-y-2">
              <div className="rounded-2xl p-3 text-[12px] font-bold text-slate-600 leading-relaxed" style={{ background: 'rgb(var(--bg-slate-50))' }}>
                <span className="text-purple-600">已完成</span> · <span className="text-amber-700">进行中</span> · <span className="text-slate-500">未解锁</span> ——
                完成当前路径的关卡即可解锁后续阶段，深入扎根、向上结果。
              </div>
              {LEVELS.map(lvl => {
                const lk = isLevelUnlocked(lvl.id, state.progress);
                const p = levelProgress(lvl.id, state.progress);
                const completed = p.ratio >= 1;
                const Icon = lvl.icon;
                return (
                  <div key={lvl.id} className="flex items-start rounded-2xl p-3" style={{ background: 'rgb(var(--bg-slate-50))', gap: 10 }}>
                    <div className="rounded-xl flex items-center justify-center flex-shrink-0" style={{ width: 36, height: 36, background: lvl.baseColor }}>
                      <Icon size={18} color={lvl.titleColor} strokeWidth={2.4} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-black text-slate-900 leading-tight">
                        {lvl.id} · {lvl.title}
                      </p>
                      <p className="text-[12px] text-slate-500 font-bold mt-0.5 leading-snug">{lvl.description}</p>
                      <p
                        className="text-[12px] mt-1 font-bold"
                        style={{ color: completed ? 'rgb(var(--fg-violet-600))' : lk.unlocked ? 'rgb(var(--fg-amber-700))' : 'rgb(var(--fg-slate-400))' }}
                      >
                        {completed ? `✓ 已完成 · ${p.total} 课` : lk.unlocked ? `· 进行中 · ${p.done}/${p.total}` : `🔒 解锁条件：${lk.reason}`}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default MapView;
