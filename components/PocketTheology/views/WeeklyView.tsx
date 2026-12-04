import React, { useState, useEffect } from 'react';
import { getWeekKey, getWeekRange, fmtDate } from '../helpers';
import { LESSONS, TRADITIONS, LEVELS } from '../constants';
import type { PTLesson } from '../types';
import { copyText, COPY_FAILED_HINT } from '../../../services/clipboard';
import { Calendar, Check, Heart, Sparkles } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';
import { STOCK_PHOTOS } from '../../../services/stockPhotos';

const STOCK_STUDY_BG = STOCK_PHOTOS.libraryBooks;

const WeeklyView: React.FC = () => {
  const { state, setState, setRoute } = usePT();
  /** 复制之后那句话 —— **按真实结果**，不是恒定的「已复制」。 */
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const weekKey = getWeekKey();
  const { start: weekStart, end: weekEnd } = getWeekRange();

  // Mark as seen on mount
  useEffect(() => {
    if (state.lastWeeklyReportSeen !== weekKey) {
      setState(s => ({ ...s, lastWeeklyReportSeen: weekKey }));
    }
  }, []);

  const weekLessons = LESSONS.filter(l => {
    const p = state.progress[l.id];
    if (!p) return false;
    const t = new Date(p.completedAt);
    return t >= weekStart && t <= weekEnd;
  }).sort((a, b) => new Date(state.progress[a.id].completedAt).getTime() - new Date(state.progress[b.id].completedAt).getTime());

  const totalMinutes = weekLessons.reduce((acc, l) => acc + l.estimatedMinutes, 0);
  const totalXp = weekLessons.reduce((acc, l) => acc + l.xpReward, 0);

  // Group by level
  const byLevel: Record<string, PTLesson[]> = {};
  weekLessons.forEach(l => {
    const key = l.levelId || (l.traditionId ? TRADITIONS.find(t => t.id === l.traditionId)?.name || '其他' : '其他');
    if (!byLevel[key]) byLevel[key] = [];
    byLevel[key].push(l);
  });

  // Find longest journal entry this week
  const weekJournal = state.journal.filter(e => {
    const t = new Date(e.savedAt);
    return t >= weekStart && t <= weekEnd;
  });
  const topReflection = weekJournal.length > 0
    ? weekJournal.reduce((a, b) => a.text.length > b.text.length ? a : b)
    : null;

  const handleShare = () => {
    const tradLessons = weekLessons.filter(l => l.traditionId);
    const levelLessons = weekLessons.filter(l => l.levelId);
    const summary = [
      '我在 AMAS 口袋神学的本周回顾 ✨',
      '',
      `📅 ${fmtDate(weekStart)} – ${fmtDate(weekEnd)}`,
      `✅ 完成 ${weekLessons.length} 关`,
      `⏱️ 学习 ${totalMinutes} 分钟`,
      `⚡ +${totalXp} XP`,
      `🔥 连续 ${state.streak.current} 天`,
      '',
      levelLessons.length > 0 ? `📚 路径：${[...new Set(levelLessons.map(l => LEVELS.find(lv => lv.id === l.levelId)?.title).filter(Boolean))].join(' / ')}` : '',
      tradLessons.length > 0 ? `🏛️ 传统：${[...new Set(tradLessons.map(l => TRADITIONS.find(t => t.id === l.traditionId)?.name).filter(Boolean))].join(' / ')}` : '',
      '',
      topReflection ? `💭 「${topReflection.text.slice(0, 80)}${topReflection.text.length > 80 ? '...' : ''}」` : '',
      '',
      '每天 3 分钟，神学一点一点扎根。',
    ].filter(Boolean).join('\n');
    void copyText(summary).then(ok => {
      setCopyToast(ok ? '回顾已复制到剪贴板' : COPY_FAILED_HINT);
      setTimeout(() => setCopyToast(null), ok ? 2000 : 4000);
    });
  };

  return (
    <>
      <Header title="本周回顾" subtitle={`${fmtDate(weekStart)} – ${fmtDate(weekEnd)}`} onBackLocal={() => setRoute({ name: 'home' })} />
      <div className="px-4 py-4 space-y-4">
        {weekLessons.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-400">
            <Calendar size={32} className="opacity-40 mb-3" />
            <p className="text-xs font-bold">本周还没有学习记录</p>
            <p className="text-[10px] mt-1 text-center max-w-[240px] leading-relaxed">下周回来时，这里会自动汇总你的成长。</p>
            <button onClick={() => setRoute({ name: 'home' })} className="mt-5 px-5 py-2 bg-[#04285F] text-white rounded-full text-[12px] font-bold">现在学一关</button>
          </div>
        ) : (
          <>
            {/* Hero stats */}
            <section className="relative overflow-hidden rounded-3xl text-white" style={{ background: 'linear-gradient(135deg,#04285F 0%,#0A3878 50%,#0F4690 100%)' }}>
              <div className="absolute right-0 top-0 bottom-0 w-32 opacity-15 pointer-events-none" style={{ backgroundImage: `url(${STOCK_STUDY_BG})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
              <div className="relative p-5">
                <p className="text-[10px] font-black tracking-widest text-[#E8C98C] uppercase mb-1">本周成长</p>
                <h2 className="text-[26px] font-black leading-tight">完成 {weekLessons.length} 关</h2>
                <div className="grid grid-cols-3 gap-3 mt-5">
                  <div>
                    <p className="text-[18px] font-black text-[#E8C98C]">{totalMinutes}</p>
                    <p className="text-[10px] text-white/70 mt-0.5">分钟学习</p>
                  </div>
                  <div>
                    <p className="text-[18px] font-black text-[#E8C98C]">+{totalXp}</p>
                    <p className="text-[10px] text-white/70 mt-0.5">XP 获得</p>
                  </div>
                  <div>
                    <p className="text-[18px] font-black text-[#E8C98C]">{state.streak.current}</p>
                    <p className="text-[10px] text-white/70 mt-0.5">连续天数</p>
                  </div>
                </div>
              </div>
            </section>

            {/* Lessons by level */}
            <section>
              <h3 className="text-[14px] font-bold text-slate-900 mb-2 px-1">本周走过的路</h3>
              <div className="space-y-2">
                {Object.entries(byLevel).map(([key, ls]) => {
                  const lvl = LEVELS.find(l => l.id === key);
                  const titleText = lvl ? `${lvl.id} · ${lvl.title}` : key;
                  const color = lvl?.titleColor || '#1F4530';
                  const bg = lvl?.baseColor || '#DCEFCB';
                  return (
                    <div key={key} className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center" style={{ gap: 6 }}>
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full" style={{ background: bg, color }}>{titleText}</span>
                        </div>
                        <span className="text-[10px] font-black text-slate-400">{ls.length} 关</span>
                      </div>
                      <div className="space-y-1.5">
                        {ls.map(l => (
                          <div key={l.id} className="flex items-center text-[12px] text-slate-700" style={{ gap: 8 }}>
                            <Check size={12} className="text-emerald-500 flex-shrink-0" strokeWidth={3} />
                            <span className="truncate">{l.title}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Top reflection */}
            {topReflection && (
              <section>
                <h3 className="text-[14px] font-bold text-slate-900 mb-2 px-1">最深的一句反思</h3>
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm">
                  <div className="flex items-center mb-2" style={{ gap: 6 }}>
                    <Heart size={12} className="text-rose-500" fill="currentColor" />
                    <p className="text-[11px] font-bold text-slate-500">{topReflection.lessonTitle}</p>
                  </div>
                  <p className="text-[11px] text-slate-500 italic mb-2 leading-relaxed border-l-2 border-slate-200 pl-2.5">{topReflection.prompt}</p>
                  <p className="text-[13px] text-slate-800 leading-relaxed whitespace-pre-wrap">{topReflection.text}</p>
                </div>
              </section>
            )}

            {/* Share + continue */}
            <div className="flex" style={{ gap: 8 }}>
              <button onClick={handleShare} className="flex-1 py-3.5 bg-white text-[#04285F] rounded-2xl font-bold text-sm border border-slate-200 active:scale-95 transition flex items-center justify-center" style={{ gap: 6 }}>
                <Sparkles size={14} /> 分享回顾
              </button>
              <button onClick={() => setRoute({ name: 'home' })} className="flex-1 py-3.5 bg-[#04285F] text-white rounded-2xl font-bold text-sm active:scale-95 transition">继续学习</button>
            </div>
            <p className="text-[10px] text-slate-400 text-center pt-2">下周回来时，这张周报会自动更新。</p>
          </>
        )}

        {copyToast && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 bg-slate-800 text-white px-4 py-2 rounded-full text-xs font-bold shadow-lg z-[100] animate-fade-in flex items-center">
            <Check size={14} className="mr-2 text-emerald-400 shrink-0" />
            <span className="leading-relaxed">{copyToast}</span>
          </div>
        )}
      </div>
    </>
  );
};

export default WeeklyView;
