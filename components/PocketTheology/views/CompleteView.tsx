import React, { useState } from 'react';
import { LESSONS, LEVELS, TRADITIONS, BADGES } from '../constants';
import { copyText } from '../../../services/clipboard';
import { Check, Zap, Flame, Sparkles } from 'lucide-react';
import { usePT } from '../ptContext';
import type { PTQuizResult } from '../types';

const CompleteView: React.FC<{ lessonId: string; gained: { xp: number; streakDelta: number; newBadges: string[] }; result?: PTQuizResult }> = ({ lessonId, gained, result }) => {
  const { state, setRoute } = usePT();
  const lesson = LESSONS.find(l => l.id === lessonId);
  const sameSet = lesson?.levelId
    ? LESSONS.filter(l => l.levelId === lesson.levelId && l.order > (lesson?.order || 0) && l.steps).sort((a, b) => a.order - b.order)
    : lesson?.traditionId
      ? LESSONS.filter(l => l.traditionId === lesson.traditionId && l.order > (lesson?.order || 0) && l.steps).sort((a, b) => a.order - b.order)
      : [];
  const nextInSet = sameSet[0];
  const isReplay = gained.xp === 0;
  const [shareToast, setShareToast] = useState<string | null>(null);

  const handleShareCompletion = async () => {
    const lvl = lesson?.levelId ? LEVELS.find(l => l.id === lesson.levelId) : null;
    const trad = lesson?.traditionId ? TRADITIONS.find(t => t.id === lesson.traditionId) : null;
    const context = lvl ? `${lvl.id} · ${lvl.title}` : trad ? trad.name : '';
    const text = [
      '我刚在 AMAS 口袋神学完成了一关 ✨',
      '',
      `📖 ${lesson?.title}`,
      context ? `🏷️ ${context}` : '',
      !isReplay && gained.xp > 0 ? `⚡ +${gained.xp} XP` : '',
      state.streak.current > 0 ? `🔥 连续 ${state.streak.current} 天` : '',
      !isReplay && gained.newBadges.length > 0 ? `🏆 新解锁：${gained.newBadges.map(bid => BADGES.find(b => b.id === bid)?.title).filter(Boolean).join(' / ')}` : '',
      '',
      '每天 3 分钟，神学一点一点扎根。',
    ].filter(Boolean).join('\n');

    // Prefer native share (iOS share sheet → 微信 / 朋友圈 / AirDrop / 邮件)
    const navAny = (navigator as any);
    if (navAny.share) {
      try {
        await navAny.share({ title: '口袋神学 · 学习记录', text });
        return;
      } catch (e) {
        // user cancelled or share failed - fall through to clipboard
      }
    }
    /* 原来是 `await navigator.clipboard?.writeText(text)` —— 这台设备没有
       剪贴板 API 时 `await undefined` 照样落进成功分支，于是在没复制的情况下
       说「已复制到剪贴板」。收到 services/clipboard 里按真实结果判。 */
    const ok = await copyText(text);
    setShareToast(ok ? '已复制到剪贴板，可粘贴到任何对话' : '没能复制到剪贴板，可以截图保存这一屏');
    setTimeout(() => setShareToast(null), ok ? 2500 : 4000);
  };

  return (
    <div className="fixed inset-0 z-[80] bg-gradient-to-br from-[#04285F] via-[#0A3878] to-[#0F4690] flex flex-col items-center justify-center p-6 animate-fade-in text-white text-center">
      <div className="w-20 h-20 rounded-full bg-[#E8C98C] flex items-center justify-center mb-5 shadow-2xl animate-scale-in">
        <Check size={42} className="text-[#04285F]" strokeWidth={3.5} />
      </div>
      <h2 className="text-[24px] font-black mb-1 tracking-tight">{isReplay ? '回顾完成' : '今日 3 分钟 · 完成'}</h2>
      <p className="text-white/80 text-sm max-w-xs">{lesson?.title}</p>
      <p className="text-white/80 text-sm mt-2 mb-8 max-w-xs">
        {result && result.total > 0 && `答对 ${result.correct} / ${result.total} 题`}
        {result && result.correct < result.total && '，答错的可以在复习中心再做一遍'}
      </p>
      {!isReplay && (
        <div className="bg-white/10 backdrop-blur-md rounded-2xl px-5 py-4 mb-8 w-full max-w-xs space-y-3 border border-white/10">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-white/70 flex items-center"><Zap size={14} className="mr-1.5 text-[#E8C98C]" /> 获得 XP</span>
            <span className="text-[18px] font-black text-[#E8C98C]">+{gained.xp}</span>
          </div>
          {gained.streakDelta > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-white/70 flex items-center"><Flame size={14} className="mr-1.5 text-orange-300" /> 连续学习</span>
              <span className="text-[18px] font-black text-orange-300">+1 → {state.streak.current} 天</span>
            </div>
          )}
          {gained.newBadges.length > 0 && (
            <div className="pt-2 border-t border-white/10">
              <p className="text-[12px] font-black tracking-widest text-white/60 uppercase mb-2">新解锁勋章</p>
              <div className="flex flex-wrap" style={{ gap: 6 }}>
                {gained.newBadges.map(bid => {
                  const b = BADGES.find(x => x.id === bid); if (!b) return null;
                  return <div key={bid} className="bg-[#E8C98C] text-[#04285F] rounded-full px-3 py-1 flex items-center" style={{ gap: 4 }}><b.icon size={12} strokeWidth={2.5} /><span className="text-[12px] font-black">{b.title}</span></div>;
                })}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="w-full max-w-xs space-y-2">
        {nextInSet && <button onClick={() => setRoute({ name: 'lesson', lessonId: nextInSet.id })} className="w-full py-3.5 bg-[#E8C98C] text-[#04285F] rounded-xl font-black text-sm active:scale-95 transition">再来一关</button>}
        <button onClick={() => setRoute({ name: 'home' })} className="w-full py-3.5 bg-white/10 backdrop-blur border border-white/20 text-white rounded-xl font-bold text-sm active:scale-95 transition">返回口袋神学</button>
        <button onClick={handleShareCompletion} className="w-full py-3 bg-transparent border border-white/20 text-white/80 rounded-xl font-bold text-[12px] active:scale-95 transition flex items-center justify-center" style={{ gap: 6 }}>
          <Sparkles size={13} className="text-[#E8C98C]" /> 分享给朋友
        </button>
      </div>

      {shareToast && (
        <div className="fixed bottom-10 left-1/2 -translate-x-1/2 bg-slate-900/95 text-white px-4 py-2.5 rounded-full text-xs font-bold shadow-2xl z-[110] animate-fade-in flex items-center">
          <Check size={14} className="mr-2 text-emerald-400" />{shareToast}
        </div>
      )}
    </div>
  );
};

export default CompleteView;
