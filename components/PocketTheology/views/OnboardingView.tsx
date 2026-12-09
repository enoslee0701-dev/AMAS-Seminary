import React, { useState } from 'react';
import { LEVELS, TRADITIONS } from '../constants';
import { Sparkles, ChevronRight, ChevronLeft, Check } from 'lucide-react';
import { usePT } from '../ptContext';

const OnboardingView: React.FC = () => {
  const { setState, setRoute } = usePT();
  const [step, setStep] = useState(0); // 0=welcome, 1=stage, 2=time, 3=tradition, 4=result
  const [stage, setStage] = useState<string>('');
  const [time, setTime] = useState<number>(3);
  const [tradId, setTradId] = useState<string>('');

  // Map stage answer → recommended starting level
  const stageToLevel: Record<string, string> = {
    'exploring': 'L0',
    'new': 'L1',
    'rooted': 'L2',
    'mature': 'L3',
    'serving': 'L5',
  };
  const stageOptions = [
    { value: 'exploring', label: '我还在了解信仰', desc: '没有信主，对基督教好奇' },
    { value: 'new', label: '我刚开始信主', desc: '决志或受洗不久，想打根基' },
    { value: 'rooted', label: '我已稳定聚会一段时间', desc: '想系统读懂圣经' },
    { value: 'mature', label: '我信主多年想深化', desc: '想明白福音与神学的全貌' },
    { value: 'serving', label: '我是同工 / 服事者', desc: '想装备生命与事奉' },
  ];
  const timeOptions = [
    { value: 1, label: '极简', desc: '每天 1-2 分钟' },
    { value: 3, label: '推荐', desc: '每天 3 分钟（一关）' },
    { value: 10, label: '深耕', desc: '每天 10 分钟（2-3 关）' },
  ];
  const tradOptions = [
    { value: '', label: '不确定 / 跳过', desc: '从共同核心开始' },
    { value: 't_evangelical', label: '福音派 / 无宗派', desc: '华人教会最常见' },
    { value: 't_reformed', label: '改革宗 / 长老会', desc: '强调主权与圣约' },
    { value: 't_baptist', label: '浸信会', desc: '个人归信、信徒受洗' },
    { value: 't_methodist', label: '卫理宗', desc: '成圣与小组' },
    { value: 't_charismatic', label: '五旬节 / 灵恩派', desc: '圣灵充满与恩赐' },
    { value: 't_lutheran', label: '路德宗', desc: '因信称义与圣礼' },
    { value: 't_anglican', label: '圣公会', desc: '中道与礼仪' },
  ];

  const finishOnboarding = () => {
    const recLevelId = stageToLevel[stage] || 'L0';
    setState(s => ({
      ...s,
      onboarded: true,
      preferredStart: recLevelId,
      preferredTradition: tradId || undefined,
      dailyGoalMinutes: time,
    }));
    // Navigate to recommended level detail so user can start immediately
    setRoute({ name: 'levelDetail', levelId: recLevelId });
  };

  const skipOnboarding = () => {
    setState(s => ({ ...s, onboarded: true, dailyGoalMinutes: 3 }));
  };

  const recLevel = LEVELS.find(l => l.id === stageToLevel[stage]);
  const recTrad = tradId ? TRADITIONS.find(t => t.id === tradId) : null;

  return (
    <div className="keep-colors min-h-screen bg-gradient-to-br from-navy-900 via-navy-700 to-navy-600 text-white flex flex-col" style={{ paddingTop: 'var(--safe-top)' }}>
      {/* Progress bar */}
      <div className="px-4 flex items-center" style={{ gap: 6 }}>
        {/* 实测 30×32。引导页右上角的「跳过」是这一屏的出口之一，补到 44。 */}
        <button onClick={skipOnboarding} className="text-[12px] text-white/60 font-bold py-2 pr-2 min-w-[44px] min-h-[44px] flex items-center justify-end">跳过</button>
        <div className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden">
          <div className="h-full bg-gold-300 rounded-full transition-all" style={{ width: `${(step / 4) * 100}%` }} />
        </div>
        <span className="text-[12px] font-black text-white/60 tracking-widest">{step}/4</span>
      </div>

      <div className="flex-1 px-6 py-8 overflow-y-auto">
        {step === 0 && (
          <div className="animate-fade-in pt-6 text-center">
            <div className="w-20 h-20 rounded-full bg-gold-300 flex items-center justify-center mx-auto mb-6 shadow-2xl">
              <Sparkles size={36} className="text-navy-900" />
            </div>
            <h1 className="text-[24px] font-black mb-3 tracking-tight leading-tight">欢迎来到口袋神学</h1>
            <p className="text-[14px] text-white/75 leading-relaxed mb-8 max-w-xs mx-auto">花 30 秒回答 3 个简单问题，我们为你定制一条适合的起步路线。</p>
            <button onClick={() => setStep(1)} className="bg-gold-300 text-navy-900 rounded-full font-black px-8 py-3.5 text-[14px] active:scale-95 transition flex items-center mx-auto" style={{ gap: 6 }}>
              开始 <ChevronRight size={16} strokeWidth={3} />
            </button>
            {/* 实测 55×17，纯文字。padding 撑到 44 再用等量负 margin 还原布局。 */}
            <button onClick={skipOnboarding} className="block mx-auto mt-4 text-[12px] text-white/50 font-bold min-h-[44px] -my-3.5 py-3.5">先到处看看</button>
          </div>
        )}

        {step === 1 && (
          <div className="animate-fade-in">
            <p className="text-[12px] font-black tracking-widest text-gold-300 uppercase mb-2">问题 1 / 3</p>
            <h2 className="text-[24px] font-black mb-2 leading-tight">你目前的信仰状态是？</h2>
            <p className="text-[12px] text-white/60 mb-6">诚实选择最贴近你的，没有对错。</p>
            <div className="space-y-2.5">
              {stageOptions.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => { setStage(opt.value); setStep(2); }}
                  className="w-full text-left p-4 rounded-2xl border-2 transition active:scale-[0.99]"
                  style={{
                    background: stage === opt.value ? 'rgb(var(--bg-gold-300))' : 'rgba(255,255,255,0.06)',
                    borderColor: stage === opt.value ? 'rgb(var(--bd-gold-300))' : 'rgb(var(--bd-white) / .12)',
                    color: stage === opt.value ? 'rgb(var(--fg-navy-900))' : 'rgb(var(--fg-white))',
                  }}
                >
                  <p className="text-[14px] font-black leading-tight">{opt.label}</p>
                  <p className="text-[12px] mt-0.5 opacity-80">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="animate-fade-in">
            <p className="text-[12px] font-black tracking-widest text-gold-300 uppercase mb-2">问题 2 / 3</p>
            <h2 className="text-[24px] font-black mb-2 leading-tight">你愿意每天投入多少时间？</h2>
            <p className="text-[12px] text-white/60 mb-6">小而稳，胜过大而稀。</p>
            <div className="space-y-2.5">
              {timeOptions.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => { setTime(opt.value); setStep(3); }}
                  className="w-full text-left p-4 rounded-2xl border-2 transition active:scale-[0.99]"
                  style={{
                    background: time === opt.value ? 'rgb(var(--bg-gold-300))' : 'rgba(255,255,255,0.06)',
                    borderColor: time === opt.value ? 'rgb(var(--bd-gold-300))' : 'rgb(var(--bd-white) / .12)',
                    color: time === opt.value ? 'rgb(var(--fg-navy-900))' : 'rgb(var(--fg-white))',
                  }}
                >
                  <p className="text-[14px] font-black leading-tight">{opt.label}</p>
                  <p className="text-[12px] mt-0.5 opacity-80">{opt.desc}</p>
                </button>
              ))}
            </div>
            <button onClick={() => setStep(1)} className="mt-4 text-[12px] text-white/60 font-semibold flex items-center"><ChevronLeft size={14} />上一步</button>
          </div>
        )}

        {step === 3 && (
          <div className="animate-fade-in">
            <p className="text-[12px] font-black tracking-widest text-gold-300 uppercase mb-2">问题 3 / 3</p>
            <h2 className="text-[24px] font-black mb-2 leading-tight">你的教会背景？</h2>
            <p className="text-[12px] text-white/60 mb-6">用于推荐适合你的传统路线。可以选「不确定」。</p>
            <div className="space-y-2">
              {tradOptions.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => { setTradId(opt.value); setStep(4); }}
                  className="w-full text-left p-3.5 rounded-xl border-2 transition active:scale-[0.99]"
                  style={{
                    background: tradId === opt.value ? 'rgb(var(--bg-gold-300))' : 'rgba(255,255,255,0.06)',
                    borderColor: tradId === opt.value ? 'rgb(var(--bd-gold-300))' : 'rgb(var(--bd-white) / .12)',
                    color: tradId === opt.value ? 'rgb(var(--fg-navy-900))' : 'rgb(var(--fg-white))',
                  }}
                >
                  <p className="text-[14px] font-black leading-tight">{opt.label}</p>
                  <p className="text-[12px] mt-0.5 opacity-80">{opt.desc}</p>
                </button>
              ))}
            </div>
            <button onClick={() => setStep(2)} className="mt-4 text-[12px] text-white/60 font-semibold flex items-center"><ChevronLeft size={14} />上一步</button>
          </div>
        )}

        {step === 4 && (
          <div className="animate-fade-in text-center pt-4">
            <div className="w-20 h-20 rounded-full bg-gold-300 flex items-center justify-center mx-auto mb-5 shadow-2xl animate-scale-in">
              <Check size={42} className="text-navy-900" strokeWidth={3.5} />
            </div>
            <p className="text-[12px] font-black tracking-widest text-gold-300 uppercase mb-2">为你推荐</p>
            <h2 className="text-[24px] font-black mb-2 leading-tight">{recLevel?.id} · {recLevel?.title}</h2>
            <p className="text-[14px] text-white/70 mb-1">「{recLevel?.friendlyTitle}」</p>
            <p className="text-[12px] text-white/60 mb-6 max-w-xs mx-auto leading-relaxed">{recLevel?.description}</p>

            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 mb-6 max-w-xs mx-auto border border-white/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] text-white/70">每日目标</span>
                <span className="text-[14px] font-black text-gold-300">{time} 分钟</span>
              </div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] text-white/70">起始等级</span>
                <span className="text-[14px] font-black">{recLevel?.id}</span>
              </div>
              {recTrad && (
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-white/70">关注传统</span>
                  <span className="text-[14px] font-black">{recTrad.name}</span>
                </div>
              )}
            </div>

            <button onClick={finishOnboarding} className="w-full max-w-xs bg-gold-300 text-navy-900 rounded-2xl font-black px-6 py-4 text-[14px] active:scale-95 transition mx-auto">
              开始我的第一关
            </button>
            <button onClick={() => setStep(3)} className="block mx-auto mt-3 text-[12px] text-white/60 font-semibold flex items-center justify-center"><ChevronLeft size={14} />重新选择</button>
          </div>
        )}
      </div>
    </div>
  );
};

export default OnboardingView;
