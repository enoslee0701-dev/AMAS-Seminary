// ============================================================
// PocketTheologyView · 外壳
//
// 只管状态、同步与路由；每个子页面在 ./views/ 下各自一个文件，
// 用 usePT()（./ptContext）取共享状态。
//
// 子页面必须定义在模块层。写在这个函数体里的话，每次 setState 都会
// 造出新的组件类型，React 会把整页卸载重装 —— 学员写了反思就退回第 1 步，
// 就是这么来的（tests/components/PocketTheology/ptLessonKeepsStep.test.tsx）。
// ============================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fetchServerPtState, mergePtState, schedulePtStatePush, isPtSyncAvailable, ptSyncIdentity } from '../../services/ptSyncService';
import { scrollToTop } from '../../services/scrollToTop';
import type { PTLesson, PTQuizResult, PTRoute, PTStreak, PTUserState } from './types';
import { LEVELS, LESSONS } from './constants';
import { todayStr, yesterdayStr, loadState, saveState, xpTierFor, lessonsOfLevel, isLevelUnlocked, checkBadges } from './helpers';
import { PTContext } from './ptContext';
import HomeView from './views/HomeView';
import MapView from './views/MapView';
import LevelDetailView from './views/LevelDetailView';
import TraditionsView from './views/TraditionsView';
import TraditionDetailView from './views/TraditionDetailView';
import TopicsView from './views/TopicsView';
import TopicDetailView from './views/TopicDetailView';
import LessonView from './views/LessonView';
import CompleteView from './views/CompleteView';
import ReviewView from './views/ReviewView';
import BadgesView from './views/BadgesView';
import GlossaryView from './views/GlossaryView';
import JournalView from './views/JournalView';
import OnboardingView from './views/OnboardingView';
import WeeklyView from './views/WeeklyView';

interface Props { onBack: () => void; }

const PocketTheologyView: React.FC<Props> = ({ onBack }) => {
  const [state, setState] = useState<PTUserState>(() => loadState());
  const [route, setRoute] = useState<PTRoute>({ name: 'home' });
  useEffect(scrollToTop, [route]);
  const [lifeTreeGuideOpen, setLifeTreeGuideOpen] = useState(false);

  // Cross-device sync: pull the server backup once on mount and merge it
  // into local state ("most progress wins" — see mergePtState). Skipped
  // entirely when no backend / not signed in.
  const syncedRef = useRef(false);
  useEffect(() => {
    if (syncedRef.current || !isPtSyncAvailable()) return;
    syncedRef.current = true;
    let cancelled = false;
    /* 服务端那份是按人存的。取回到合并之间要是换了人，就会把甲的 XP 与
       灵修札记合进乙的本机状态 —— 取之前把身份记下来，回来再核一次。 */
    const owner = ptSyncIdentity();
    void fetchServerPtState().then(server => {
      if (cancelled || !server) return;
      if (!owner || ptSyncIdentity() !== owner) return;
      setState(local => mergePtState(local, server));
    });
    return () => { cancelled = true; };
  }, []);

  /**
   * 这台设备存不下的时候要说出来。
   *
   * `saveState` 一直是会回报成败的（`writeScoped` 在配额满 / 浏览器不让存 /
   * 没有可用身份时返回 false），可这里原来把返回值丢掉了 —— 于是学员的 XP、
   * 连续天数、徽章与灵修札记一概留不下来，界面却照常显示，重开之后回到
   * 上一次存下的那份，中间一个字都没说。课程进度那处（第七十二包）已经
   * 定过调子：写不成不许当没事发生。
   */
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    setSaveFailed(!saveState(state));
    schedulePtStatePush(state);
  }, [state]);

  const completeLesson = (lessonId: string, result?: PTQuizResult) => {
    const lesson = LESSONS.find(l => l.id === lessonId);
    if (!lesson) return;
    const score = result && result.total > 0 ? Math.round((result.correct / result.total) * 100) : undefined;
    const done = state.progress[lessonId];
    if (done) {
      /* 重做：只在答得更好时更新分数。 */
      if (score !== undefined && score > (done.score ?? -1)) {
        setState(s => ({ ...s, progress: { ...s.progress, [lessonId]: { ...done, score } } }));
      }
      setRoute({ name: 'complete', lessonId, gained: { xp: 0, streakDelta: 0, newBadges: [] }, result });
      return;
    }
    const today = todayStr();
    const prev = state.streak;
    const newCurrent = prev.lastDate === today ? prev.current : (prev.lastDate === yesterdayStr() ? prev.current + 1 : 1);
    const nextStreak: PTStreak = { current: newCurrent, longest: Math.max(prev.longest, newCurrent), lastDate: today };
    const streakDelta = nextStreak.current - prev.current;
    const next: PTUserState = {
      ...state,
      xp: state.xp + lesson.xpReward,
      streak: nextStreak,
      progress: { ...state.progress, [lessonId]: { status: 'completed', ...(score === undefined ? {} : { score }), completedAt: new Date().toISOString() } },
      badges: state.badges,
      journal: state.journal ?? [],
      favorites: state.favorites ?? [],
    };
    next.badges = checkBadges(next);
    const newBadges = next.badges.filter(b => !state.badges.includes(b));
    /* 札记与收藏取最新的：最后一步是「想一想」时，反思与完成在同一次点击里写入，
       直接用 next 会把刚写的那条盖掉。 */
    setState(s => ({ ...next, journal: s.journal ?? [], favorites: s.favorites ?? [] }));
    setRoute({ name: 'complete', lessonId, gained: { xp: lesson.xpReward, streakDelta, newBadges }, result });
  };

  // Derived
  const recommendedLesson = useMemo<PTLesson | null>(() => {
    // Find first uncompleted playable lesson in lowest unlocked level (L0 → L8)
    for (const lvl of LEVELS) {
      const lk = isLevelUnlocked(lvl.id, state.progress);
      if (!lk.unlocked) continue;
      const lessons = lessonsOfLevel(lvl.id);
      const next = lessons.find(l => l.steps && !state.progress[l.id]);
      if (next) return next;
    }
    return null;
  }, [state.progress]);
  const currentTier = xpTierFor(state.xp);

  const shared = {
    state, setState, setRoute, onBack, completeLesson,
    recommendedLesson, currentTier, lifeTreeGuideOpen, setLifeTreeGuideOpen,
  };

  /*
   * 存不下就摆在最上面，每个子页面都看得见 —— **引导页也要**：
   * 没有可用身份时读不出旧状态，学员看到的就是一张全新的引导页，
   * 而他接下来做的一切同样留不下来。那时候更该先说一声。
   */
  const saveBanner = saveFailed ? (
    <div
      data-testid="pt-save-status"
      role="status"
      className="mx-4 mt-3 p-3 rounded-xl bg-amber-50 border border-amber-100 text-[12px] text-amber-800 leading-relaxed"
    >
      <p>
        这台设备没能存下口袋神学的进度（可能是存储空间满了、浏览器不让存，
        或当前没有可用的登录身份）：这次的 XP、连续天数与札记，
        重开之后会回到上一次存下的那份。
      </p>
      {/* 写成了才改口 —— 这颗按钮真的再写一次，并按真实结果决定还挂不挂着。 */}
      <button
        type="button"
        onClick={() => setSaveFailed(!saveState(state))}
        className="mt-2 px-3 py-1.5 rounded-full bg-amber-700 text-white text-[12px] font-bold"
      >
        再试一次保存到这台设备
      </button>
    </div>
  ) : null;

  const needsOnboarding = !state.onboarded && state.xp === 0 && Object.keys(state.progress).length === 0;
  if (needsOnboarding) {
    return (
      <PTContext.Provider value={shared}>
        {saveBanner}
        <OnboardingView />
      </PTContext.Provider>
    );
  }

  // ====================== ROOT ======================
  return (
    <PTContext.Provider value={shared}>
      <div className="min-h-screen bg-slate-50 pb-20 animate-fade-in">
        {saveBanner}
        {route.name === 'home' && <HomeView />}
        {route.name === 'map' && <MapView />}
        {route.name === 'levelDetail' && <LevelDetailView levelId={route.levelId} />}
        {route.name === 'traditions' && <TraditionsView />}
        {route.name === 'traditionDetail' && <TraditionDetailView traditionId={route.traditionId} />}
        {route.name === 'topics' && <TopicsView />}
        {route.name === 'topicDetail' && <TopicDetailView topicId={route.topicId} />}
        {route.name === 'lesson' && <LessonView key={route.lessonId} lessonId={route.lessonId} />}
        {route.name === 'complete' && <CompleteView lessonId={route.lessonId} gained={route.gained} result={route.result} />}
        {route.name === 'review' && <ReviewView />}
        {route.name === 'badges' && <BadgesView />}
        {route.name === 'glossary' && <GlossaryView expandTerm={route.expandTerm} />}
        {route.name === 'journal' && <JournalView />}
        {route.name === 'weekly' && <WeeklyView />}
      </div>
    </PTContext.Provider>
  );
};

export default PocketTheologyView;
