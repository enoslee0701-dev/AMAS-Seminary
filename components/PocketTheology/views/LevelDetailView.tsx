import React from 'react';
import { LEVELS } from '../constants';
import { lessonsOfLevel, levelProgress } from '../helpers';
import { Check, Lock, Play, Trophy } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';

const LevelDetailView: React.FC<{ levelId: string }> = ({ levelId }) => {
  const { state, setRoute } = usePT();
  const lvl = LEVELS.find(l => l.id === levelId);
  if (!lvl) return null;
  const lessons = lessonsOfLevel(levelId);
  const Icon = lvl.icon;
  const prog = levelProgress(levelId, state.progress);
  // Find first uncompleted playable lesson — this is the "current" stop
  const currentIdx = lessons.findIndex(l => l.steps && !state.progress[l.id]);

  // Zigzag pattern: 0=left, 1=center, 2=right, 1=center, repeat
  const COL_PATTERN = [1, 2, 1, 0];
  const POSITIONS = ['22%', '50%', '78%'];
  const ROW_HEIGHT = 130;

  return (
    <>
      <Header title={lvl.friendlyTitle} onBackLocal={() => setRoute({ name: 'map' })} />
      <div className="px-4 py-4">
        {/* Intro card with progress */}
        <div className="rounded-2xl p-4 mb-4" style={{ background: lvl.baseColor }}>
          <div className="flex items-center mb-3" style={{ gap: 10 }}>
            <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 40, height: 40, background: lvl.titleColor }}>
              <Icon size={20} color="rgb(var(--fg-white))" strokeWidth={2.4} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[14px] font-bold" style={{ color: lvl.titleColor }}>{lvl.description}</p>
              <p className="text-[12px] font-bold mt-0.5" style={{ color: lvl.subColor }}>已完成 {prog.done} / {prog.total} · {Math.round(prog.ratio * 100)}%</p>
            </div>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgb(var(--bg-white) / .5)' }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(prog.ratio * 100, 2)}%`, background: lvl.titleColor }} />
          </div>
        </div>

        {/* Zigzag path */}
        <div className="relative" style={{ minHeight: lessons.length * ROW_HEIGHT + 40, paddingTop: 30 }}>
          {/* Connecting dashed path background */}
          <svg
            className="absolute inset-0 pointer-events-none"
            style={{ width: '100%', height: '100%' }}
            preserveAspectRatio="none"
          >
            {lessons.slice(0, -1).map((_, i) => {
              const col1 = COL_PATTERN[i % COL_PATTERN.length];
              const col2 = COL_PATTERN[(i + 1) % COL_PATTERN.length];
              const x1 = `${[22, 50, 78][col1]}%`;
              const x2 = `${[22, 50, 78][col2]}%`;
              const y1 = 30 + i * ROW_HEIGHT + 32;
              const y2 = 30 + (i + 1) * ROW_HEIGHT + 32;
              return (
                <line
                  key={i}
                  x1={x1} y1={y1} x2={x2} y2={y2}
                  stroke="rgb(var(--fg-slate-300))"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                  strokeLinecap="round"
                />
              );
            })}
          </svg>

          {/* Lesson stops */}
          {lessons.map((l, i) => {
            const col = COL_PATTERN[i % COL_PATTERN.length];
            const leftPercent = POSITIONS[col];
            const isCompleted = !!state.progress[l.id];
            const isPlayable = !!l.steps;
            const isCurrent = i === currentIdx;
            const isFinale = i === lessons.length - 1 && isPlayable && !isCompleted && currentIdx === i;

            // Compute styling per state
            let circleBg = 'rgb(var(--bg-white))';
            let circleBorder = `3px solid ${lvl.titleColor}`;
            let iconColor = lvl.titleColor;
            let circleShadow = '0 4px 12px rgba(0,0,0,0.08)';
            let badge: React.ReactNode = <span className="text-[20px] font-black">{l.order}</span>;

            if (isCompleted) {
              circleBg = 'rgb(var(--bg-emerald-500))';
              circleBorder = '3px solid rgb(var(--bd-emerald-600))';
              iconColor = 'rgb(var(--fg-white))';
              badge = <Check size={26} strokeWidth={3.5} />;
            } else if (!isPlayable) {
              circleBg = 'rgb(var(--bg-slate-100))';
              circleBorder = '3px solid rgb(var(--bd-slate-200))';
              iconColor = 'rgb(var(--fg-slate-400))';
              badge = <Lock size={20} />;
            } else if (isCurrent) {
              circleBg = lvl.titleColor;
              circleBorder = `3px solid ${lvl.titleColor}`;
              iconColor = 'rgb(var(--fg-white))';
              circleShadow = `0 0 0 6px color-mix(in srgb, ${lvl.titleColor} 20%, transparent), 0 6px 18px color-mix(in srgb, ${lvl.titleColor} 33%, transparent)`;
              badge = <Play size={24} fill="white" strokeWidth={0} className="ml-1" />;
            }

            return (
              <div
                key={l.id}
                className="absolute flex flex-col items-center"
                style={{
                  left: leftPercent,
                  top: 30 + i * ROW_HEIGHT,
                  transform: 'translateX(-50%)',
                  width: 110,
                }}
              >
                {/* "继续" chip above current */}
                {isCurrent && (
                  <div className="absolute flex flex-col items-center" style={{ top: -28, left: '50%', transform: 'translateX(-50%)' }}>
                    <div className="text-white px-3 py-1 rounded-full text-[12px] font-black whitespace-nowrap flex items-center shadow-md" style={{ background: lvl.titleColor, gap: 2 }}>
                      {isFinale ? '最后一关' : '从这里继续'}
                    </div>
                    <div style={{ width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: `5px solid ${lvl.titleColor}` }} />
                  </div>
                )}

                {/* Pulsing ring for current */}
                <div className="relative">
                  {isCurrent && (
                    <span className="absolute inset-0 rounded-full animate-ping" style={{ background: lvl.titleColor, opacity: 0.25 }} />
                  )}
                  <button
                    onClick={() => isPlayable && setRoute({ name: 'lesson', lessonId: l.id })}
                    disabled={!isPlayable}
                    className="relative rounded-full flex items-center justify-center active:scale-95 transition disabled:cursor-not-allowed"
                    style={{
                      width: 64,
                      height: 64,
                      background: circleBg,
                      border: circleBorder,
                      boxShadow: circleShadow,
                      color: iconColor,
                    }}
                    aria-label={l.title}
                  >
                    {badge}
                  </button>
                </div>

                {/* Lesson title under circle */}
                <p
                  className="text-[12px] font-bold text-center mt-2 leading-tight line-clamp-2"
                  style={{
                    color: isPlayable ? (isCurrent ? lvl.titleColor : 'rgb(var(--fg-slate-800))') : 'rgb(var(--fg-slate-400))',
                    maxWidth: 110,
                  }}
                >
                  {l.title}
                </p>

                {/* Tag pill */}
                {l.tag && isPlayable && (
                  <span className="text-[12px] font-black mt-1 px-1.5 py-0.5 rounded-full uppercase tracking-wider" style={{ background: lvl.baseColor, color: lvl.titleColor }}>
                    {l.tag}
                  </span>
                )}

                {/* XP indicator for playable+uncompleted */}
                {isPlayable && !isCompleted && !isCurrent && (
                  <span className="text-[12px] text-slate-500 font-bold mt-1">+{l.xpReward} XP</span>
                )}
                {!isPlayable && (
                  <span className="text-[12px] text-slate-500 mt-1">敬请期待</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Final celebration if all done */}
        {prog.ratio >= 1 && lessons.length > 0 && (
          <div className="mt-6 mb-4 rounded-2xl p-5 text-center" style={{ background: lvl.baseColor }}>
            <div className="w-14 h-14 rounded-full mx-auto mb-3 flex items-center justify-center" style={{ background: lvl.titleColor }}>
              <Trophy size={26} color="rgb(var(--fg-white))" />
            </div>
            <p className="text-[14px] font-black mb-1" style={{ color: lvl.titleColor }}>{lvl.title} 完成 🎉</p>
            <p className="text-[12px]" style={{ color: lvl.subColor }}>你已学完本等级的全部 {lessons.length} 关。</p>
          </div>
        )}
      </div>
    </>
  );
};

export default LevelDetailView;
