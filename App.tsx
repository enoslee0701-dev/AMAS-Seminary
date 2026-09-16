
import React, { useState, useEffect, useRef, useLayoutEffect, useCallback, Suspense } from 'react';
import Navigation from './components/Navigation';
import Dashboard from './components/Dashboard';
import AuthView from './components/AuthView';
import { resolveBack } from './services/navigation/back';
import { pushBackHandler } from './services/navigation/backButton';
import SplashView from './components/SplashView';
import ViewLoadingFallback from './components/ViewLoadingFallback';
import OfflineNotice from './components/OfflineNotice';
import { UserProfileModal, THEME_CONFIGS } from './components/VoiceRoom';
import type { Room, RoomType } from './components/VoiceRoom';

// Community types + seed data live in a dedicated, dependency-light
// module so we can use them eagerly at module/useState scope without
// pulling the heavy CommunityView component into the main bundle.
import type { CommunityPost, Conversation } from './components/community/data';
import {
  INITIAL_POSTS,
  INITIAL_CONTACTS,
  INITIAL_CONVERSATIONS,
} from './components/community/data';

// Lazy-load the voice room — it pulls in @google/genai (~150 KB) and is only
// needed when the user actually enters a room.
const VoiceRoomOverlay = React.lazy(() => import('./components/VoiceRoom/VoiceRoomOverlay'));

// Route-split heavy views. Each becomes its own chunk so the initial
// bundle only contains Dashboard / Splash / Auth / shared shell. Loaded
// on demand the first time the user navigates to them.
// ProfileView is lazy too: it pulls in recharts (~400 KB) for the stats
// chart, which would otherwise bloat the main entry chunk.
const ProfileView = React.lazy(() => import('./components/ProfileView'));
const CommunityView = React.lazy(() => import('./components/CommunityView'));
const CoursesView = React.lazy(() => import('./components/CoursesView'));
const LibraryView = React.lazy(() => import('./components/LibraryView'));
const CollegeView = React.lazy(() => import('./components/CollegeView'));
const CourseDetailView = React.lazy(() => import('./components/CourseDetailView'));
const CooperationView = React.lazy(() => import('./components/CooperationView'));
const PocketTheologyView = React.lazy(() => import('./components/PocketTheologyView'));
const ChatView = React.lazy(() => import('./components/ChatView'));
const AnnouncementsView = React.lazy(() => import('./components/AnnouncementsView'));
const CoursePathView = React.lazy(() => import('./components/College/CoursePathView'));
const TrialCoursesView = React.lazy(() => import('./components/TrialCoursesView'));
const CustomTheologyView = React.lazy(() => import('./components/CustomTheologyView'));
import { ViewState, Course, NewsItem, AcademicLevel } from './types';
import { MOCK_COURSES, MOCK_USER, MOCK_NEWS } from './constants';
import { CheckCircle, Mic } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getAccessToken, getCurrentUser, me as fetchMe, logout as apiLogout } from './services/authService';
import { initialAvatar } from './services/imageFallback';
import { loadMyRoom, saveMyRoom } from './services/myRoomStore';
import { loadCustomGroups } from './services/customGroups';
import { loadCourseFavorites, saveCourseFavorites, FAVORITE_SAVE_FAILED_MESSAGE } from './services/courseFavorites';
import { setAssessmentIdentity } from './services/assessmentStorage';
import { setScopedIdentity, getScopedIdentity } from './services/scopedLocalStore';
import {
  markCatalogFromServer, catalogAfterFailure, catalogServerEmpty,
  type CourseCatalogState,
} from './services/courseCatalogSource';
import { hasPendingDiscoverHandoff } from './services/christianProfile/discoverHandoff';
import { listAnnouncements } from './services/announcementsService';
import {
  readNewsCache, writeNewsCache,
  type FeedStatus, type FeedOrigin,
} from './services/newsFeed';
import {
  listCourses,
  listMyProgress,
  createCourse as apiCreateCourse,
  updateCourse as apiUpdateCourse,
  setCourseProgress as apiSetCourseProgress,
} from './services/coursesService';
import { failed, failureMessage, type FailureReason } from './services/apiResult';
import { pushCourseProgress } from './services/courseProgressSync';
import { recordLocalSave } from './services/courseProgressLocalSave';
import {
  readCourseProgress, saveCourseProgress, mergeProgress,
  applyProgressToCourses, writeCourseProgressMap, stripProgressForCache,
  initialCoursesFromCache, progressFromCourses,
  type ProgressMap,
} from './services/courseProgressStore';

/**
 * Fullscreen fallback shown while the VoiceRoomOverlay lazy chunk loads.
 * Matches the default room theme gradient so the transition from tap to
 * loaded overlay feels continuous instead of a black flash.
 */
const VoiceRoomLoadingFallback: React.FC = () => (
  <div className="fixed inset-0 z-[9999] bg-gradient-to-b from-slate-900 via-blue-950 to-black flex flex-col items-center justify-center">
    <div className="w-16 h-16 rounded-full bg-white/10 border border-white/15 flex items-center justify-center mb-4">
      <Mic size={28} className="text-white animate-pulse" />
    </div>
    <p className="text-white/80 text-sm font-medium">正在进入语音房…</p>
  </div>
);

const App: React.FC = () => {
  const { t } = useTranslation();
  const [showSplash, setShowSplash] = useState(true);
  // Seed currentUser/isLoggedIn synchronously from localStorage so the UI
  // can render the right view immediately. If there's a stored access
  // token we then *asynchronously* validate it against /api/auth/me — see
  // the boot effect below; a 401 will clear the session.
  const [currentUser, setCurrentUser] = useState<any>(() => {
    try {
      const cached = getCurrentUser();
      if (cached) return cached;
      const saved = localStorage.getItem('amas_current_user');
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    try {
      // Trust either a stored access token OR a legacy mock user record.
      // The boot effect below promotes (or revokes) the session.
      if (getAccessToken()) return true;
      return !!localStorage.getItem('amas_current_user');
    } catch (e) {
      return false;
    }
  });

  // On cold start: if we have a stored access token, hit /api/auth/me to
  // confirm the session is still valid. On 401, clear tokens and bounce
  // back to the auth view. We skip the call entirely when there's no
  // VITE_API_BASE_URL configured (local-only mode) since the request
  // would always fail.
  useEffect(() => {
    const access = getAccessToken();
    if (!access) return;
    const apiBase = (import.meta as any).env?.VITE_API_BASE_URL;
    if (!apiBase) return;
    let cancelled = false;
    (async () => {
      try {
        const user = await fetchMe();
        if (cancelled) return;
        const merged = {
          ...user,
          name: user.name,
          email: user.email,
          role: user.role,
          degree: user.degree ?? currentUser?.degree ?? 'M.Div',
          // Final fallback uses a local SVG initial-circle so we never depend
          // on ui-avatars (often slow/blocked for mainland-China users).
          avatar: user.avatar ?? currentUser?.avatar ?? initialAvatar(user.id ?? user.name ?? 'anon', user.name),
        };
        setCurrentUser(merged);
        setIsLoggedIn(true);
        try { localStorage.setItem('amas_current_user', JSON.stringify(merged)); } catch {}
      } catch (e: any) {
        if (cancelled) return;
        if (e?.status === 401) {
          try { localStorage.removeItem('amas_current_user'); } catch {}
          setCurrentUser(null);
          setIsLoggedIn(false);
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  
  // 冷启动落在哪一屏。从网页版快速探索跳进来（URL 带 5 项初步状态）时直接进
  // 「定制化神学」——那 5 项状态就展示在成长档案入口，用户不用自己找回去。
  const [currentView, setCurrentView] = useState<ViewState>(
    () => (hasPendingDiscoverHandoff() ? ViewState.CUSTOM_THEOLOGY : ViewState.HOME),
  );
  // Deep-link target inside CollegeView (e.g. directly open '学科介绍').
  const [pendingCollegeItem, setPendingCollegeItem] = useState<string | null>(null);
  // Which course-path tier to focus when opening COURSE_PATH (null = full overview).
  const [coursePathTier, setCoursePathTier] = useState<import('./components/College/programData').ProgramTier | null>(null);
  const openCoursePath = (tier?: import('./components/College/programData').ProgramTier) => {
    setCoursePathTier(tier ?? null);
    setCurrentView(ViewState.COURSE_PATH);
  };
  const handleOpenCollegeItem = (item: string) => {
    setPendingCollegeItem(item);
    setCurrentView(ViewState.COLLEGE_OVERVIEW);
  };
  const [communityTab, setCommunityTab] = useState<'rooms' | 'feed' | 'directory' | 'prayer'>('rooms');
  /* 收藏的课程。改之前是 useState<string[]>([]) —— 既不落盘也不向任何地方
     同步，刷新一次全没。课程收藏后端没有任何对应端点（backend/src/routes 里
     只有 library 那两条），所以本地不是影子副本而是唯一的存储；
     不写就等于这个功能不存在。按身份分键，见 services/courseFavorites.ts。 */
  const [favoriteCourseIds, setFavoriteCourseIds] = useState<string[]>(
    () => loadCourseFavorites(currentUser?.id),
  );
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);

  /**
   * 每个标签页各自的滚动位置。
   *
   * 打开一门课时整棵标签页子树连同 <main> 一起卸载（下面那个
   * selectedCourseId 三元），返回时重新挂载，滚动位置回到顶端。
   * 用户在课程列表往下翻了很久、点开一门课、返回，得从头再翻一遍；
   * 切标签页再切回来同理。
   *
   * 实际在滚的容器**两种情况都有**：<main> 自己带 overflow-y-auto，但在
   * 课程页上它撑到了内容全高（实测 scrollHeight === clientHeight === 1979），
   * 真正在滚的是文档 —— Dashboard 的吸顶栏也是监听 window scroll 的。
   * 所以两个来源都要管：只挂 <main> 的 onScroll 会一次都不触发，
   * 恢复逻辑形同虚设（本轮第一版就是这样，测出来永远 0 → 0）。
   */
  const mainRef = useRef<HTMLElement | null>(null);
  const scrollMemo = useRef<Partial<Record<ViewState, number>>>({});

  /** 当前真正在滚的那个容器的偏移量。 */
  const readScroll = useCallback(() => {
    const el = mainRef.current;
    if (el && el.scrollHeight > el.clientHeight + 4) return el.scrollTop;
    return window.scrollY || document.documentElement.scrollTop || 0;
  }, []);

  useEffect(() => {
    if (selectedCourseId) return;        // 课程详情自己管自己的滚动
    const save = () => { scrollMemo.current[currentView] = readScroll(); };
    const el = mainRef.current;
    window.addEventListener('scroll', save, { passive: true });
    el?.addEventListener('scroll', save, { passive: true });
    return () => {
      window.removeEventListener('scroll', save);
      el?.removeEventListener('scroll', save);
    };
  }, [currentView, selectedCourseId, readScroll]);

  useLayoutEffect(() => {
    if (selectedCourseId) return;
    const want = scrollMemo.current[currentView] ?? 0;
    // 内容是 lazy + Suspense 的：刚挂载时高度可能还不够，直接设会被夹到 0。
    // 连着几帧重试，到位就停。
    let tries = 0;
    let raf = 0;
    const apply = () => {
      const el = mainRef.current;
      if (el && el.scrollHeight > el.clientHeight + 4) el.scrollTop = want;
      else window.scrollTo(0, want);
      if (Math.abs(readScroll() - want) > 2 && tries++ < 15) raf = requestAnimationFrame(apply);
    };
    raf = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(raf);
  }, [currentView, selectedCourseId, readScroll]);


  // --- Persistent News State ---
  /**
   * 公告列表**连同它是哪来的**一起存。
   *
   * 原来只存列表：`localStorage['amas_news'] ?? MOCK_NEWS`，读出来之后
   * 谁也说不清手上这份是上次真取到的，还是源码里写死的示例公告。
   * 首页和公告页都照着它显示，于是示例公告就成了「学院公告」。
   */
  const [newsFeed, setNewsFeed] = useState<{ items: NewsItem[]; origin: FeedOrigin }>(
    () => readNewsCache(MOCK_NEWS),
  );
  const newsItems = newsFeed.items;
  const setNewsItems = React.useCallback((items: NewsItem[]) => {
    setNewsFeed(prev => ({ ...prev, items }));
  }, []);

  /**
   * 这次拉取走到哪一步了。**只记拉取本身**，不记屏幕上那份是谁给的 ——
   * 后者是 newsFeed.origin 的事。两件事分开记，合成的时候才说得准：
   * 「还在加载，下面摆的是示例」和「没拉到，下面是上次取到的」
   * 是两句不同的话。
   *
   * 服务端返回空数组是**真答复**（「现在一条公告都没有」），照收；
   * 原来那条 `length > 0` 会把空答复当成失败，于是继续展示示例公告。
   */
  const [newsFetch, setNewsFetch] = useState<
    { phase: 'loading' } | { phase: 'server' } | { phase: 'failed'; reason: FailureReason }
  >({ phase: 'loading' });

  /** 交给首页与公告页的来源状态 —— 两边读同一个值，说同一句话。 */
  const newsStatus: FeedStatus = React.useMemo(() => {
    if (newsFetch.phase === 'server') return { source: 'server' };
    if (newsFetch.phase === 'loading') return { source: 'loading', origin: newsFeed.origin };
    return { source: 'local', reason: newsFetch.reason, origin: newsFeed.origin };
  }, [newsFetch, newsFeed.origin]);

  const loadAnnouncements = React.useCallback(async () => {
    setNewsFetch({ phase: 'loading' });
    try {
      const res = await listAnnouncements();
      if (failed(res)) {
        setNewsFetch({ phase: 'failed', reason: res.reason });
        return;
      }
      /* 服务端那份到手，它就是当前真公告。万一下次拉取失败，屏幕上留着的
         正是这一份 —— 那时它的身份是「上次取到的」，所以 origin 记 cache。 */
      setNewsFeed({ items: res.data, origin: 'cache' });
      setNewsFetch({ phase: 'server' });
    } catch (err) {
      console.warn('[App] listAnnouncements failed:', err);
      setNewsFetch({ phase: 'failed', reason: 'network' });
    }
  }, []);

  /* 首屏拉一次。原来这里抄了一份和 loadAnnouncements 一模一样的实现，
     两份迟早漂移（ARCHITECTURE_RULES §10）—— 改成调同一个。 */
  useEffect(() => { void loadAnnouncements(); }, [loadAnnouncements]);

  /**
   * 只有服务端那份才写进本机缓存。
   *
   * 原来是无条件写回，于是**示例公告被写进了缓存** —— 下次启动它看起来
   * 就像「上次取到的」，来源从此不可考。这是首页那条谎话最隐蔽的一段。
   */
  useEffect(() => {
    if (newsFetch.phase !== 'server') return;
    writeNewsCache(newsItems);
  }, [newsItems, newsFetch.phase]);

  // --- Persistent Voice Room State ---
  const [activeVoiceRoom, setActiveVoiceRoom] = useState<Room | null>(null);
  const [isRoomMinimized, setIsRoomMinimized] = useState(false);
  const [isMicOn, setIsMicOn] = useState(false);
  const [myRoom, setMyRoom] = useState<Room | null>(() => {
    try {
      /* 原来这里直接读写全局键 `amas_my_room`，而 Room 里有 password（私密房口令）——
         同一台设备换个账号登录，「我的房间」就成了上一个人那间，连口令一起继承。
         现在走 services/myRoomStore（按账号分桶，见那里的说明）。 */
      const parsed = loadMyRoom<Omit<Room, 'icon'> & { type: RoomType }>();
      if (!parsed) return null;
      const config = THEME_CONFIGS[parsed.type];
      return { ...parsed, icon: config?.icon };
    } catch { return null; }
  });
  useEffect(() => {
    if (myRoom) {
      const { icon, ...serializable } = myRoom as any;
      saveMyRoom(serializable);
    } else {
      saveMyRoom(null);
    }
  }, [myRoom]);
  const [posts, setPosts] = useState<CommunityPost[]>(INITIAL_POSTS);
  const [showToastMsg, setShowToastMsg] = useState<string | null>(null);

  // Chat Navigation State
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  /* 自建群聊读写收到 services/customGroups.ts：按身份分键、逐项校验、
     旧全局键一次性迁移。原来的写法有两个实测出来的问题 ——
     键不带身份（换个人登录就看得见别人建的群），以及只挡语法坏掉的 JSON、
     挡不住「合法 JSON 但不是数组」（把键写成 '"x"' 会被摊成一堆单字符，
     会话列表直接打不开）。 */
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const combined = [...INITIAL_CONVERSATIONS, ...loadCustomGroups(currentUser?.id)];
    return Array.from(new Map(combined.map(item => [item.id, item])).values());
  });

  /* 身份变了（登录 / 切换 / 登出）就按新身份重算会话列表。
     组件不会因为换人而重新挂载，光靠上面的初始化值不够 ——
     登出后必须把上一个身份的自建群从列表里撤掉，否则下一个人还看得见。 */
  const currentUserId = currentUser?.id ?? null;

  /* 评估与成长档案（Christian Profile 结果、每题作答、事奉倾向、实践证据）
     原本存在全局键上、读的时候不看是谁 —— 甲完成评估后登出、乙在同一台设备
     登录，打开「定制化神学」看到的是甲那份已完成的结果（实测复现）。
     那是本应用里最私人的一份数据。

     那一层的读写点遍布评估流程，逐个传 userId 会改动大量与本次缺陷无关的
     签名、反而更容易漏，所以由这里设一次当前身份。
     用 useLayoutEffect 是因为下面的视图（含懒加载的 CustomTheologyView）
     一挂载就会读，必须在那之前设好。没有身份时设 null，那一层就既不读也不写。 */
  React.useLayoutEffect(() => {
    setAssessmentIdentity(currentUserId);
    /* 第二批按身份分桶的本机数据（事工合作表单留档、讲道笔记）走同一套。
       同样要在懒加载视图挂载之前设好。 */
    setScopedIdentity(currentUserId);
  }, [currentUserId]);
  useEffect(() => {
    const combined = [...INITIAL_CONVERSATIONS, ...loadCustomGroups(currentUserId)];
    setConversations(Array.from(new Map(combined.map(item => [item.id, item])).values()));
  }, [currentUserId]);

  /* 收藏的课程同理：登录 / 切换 / 登出都按新身份重算，否则登出后
     上一个身份的收藏还留在内存里，下一个人看得见。 */
  useEffect(() => {
    setFavoriteCourseIds(loadCourseFavorites(currentUserId));
  }, [currentUserId]);

  /* 学习进度也按身份重算：上一个人的进度不能留在界面上（他的那份在他自己的桶里，
     这里只是把内存中的课程对象换成当前账号那一份）。 */
  useEffect(() => {
    /* 挂载时也跑一次：离线启动（拿不到目录、也拿不到服务端进度）就靠这一条把
       这台设备上记下的进度贴回课程列表 —— 否则「离线打开还在」只是句空话。 */
    setAllCourses(prev => applyProgressToCourses(prev, readCourseProgress()));
  }, [currentUserId]);

  /* 「我开的那间房」同理，而且更要紧：Room 里带 password。
     换人之后不重算的话，甲那间房会留在内存里，跟着上面那个 effect
     被写进**乙的**桶 —— 等于把甲的房间连口令一起送给乙。
     这里不去动 activeVoiceRoom（人还在房里就让他自己退），只重算归属。 */
  const skipFirstMyRoomReload = useRef(true);
  useEffect(() => {
    if (skipFirstMyRoomReload.current) { skipFirstMyRoomReload.current = false; return; }
    const parsed = loadMyRoom<Omit<Room, 'icon'> & { type: RoomType }>();
    setMyRoom(parsed ? { ...parsed, icon: THEME_CONFIGS[parsed.type]?.icon } : null);
  }, [currentUserId]);

  // --- User Profile Modal State ---
  const [viewingUserProfile, setViewingUserProfile] = useState<{name: string; avatar: string; role: string; id: string} | null>(null);

  // --- Course State ---
  /* 首屏：目录来自缓存（拿不到 / 坏了 / 读的时候抛，都退回内置那份），
     进度只认当前账号自己那份。
     原来这里有两条路会把进度整个绕开 —— 缓存不存在直接 return MOCK_COURSES、
     catch 里也是 —— 于是离线重启、或浏览器存储被禁的设备上首屏一律 0%，
     要等挂载后的 effect 才补回来。正确性不该指望一个 effect，所以三条路收成
     一个纯函数（services/courseProgressStore.initialCoursesFromCache），
     坏情况在用例里逐条喂过。 */
  const [allCourses, setAllCourses] = useState<Course[]>(() => initialCoursesFromCache({
    readRaw: () => localStorage.getItem('amas_courses'),
    base: MOCK_COURSES,
    progress: readCourseProgress(),
  }));

  /**
   * 屏幕上这份目录是学院的还是内置示例的（services/courseCatalogSource）。
   *
   * 拿不到目录时列表并不空着，所以这件事必须让学员看得见；
   * `catalogReload` 是「重试加载课程目录」那个按钮 —— 只是让下面那个启动
   * effect 再跑一遍，身份守卫与取消逻辑原样复用，不另开一条路。
   */
  const [courseCatalog, setCourseCatalog] = useState<CourseCatalogState>({ source: 'loading' });
  /** 这一趟没从账号取到学习进度（C-018）：课程页据此说一声，屏幕上贴的是本机那份。 */
  const [progressFailed, setProgressFailed] = useState(false);
  const [catalogReload, setCatalogReload] = useState(0);
  /** 刚贴上屏幕的这一份来自学院服务器 —— 等它写进缓存那一刻再记那一笔。 */
  const catalogLandedRef = useRef(false);

  /* 目录缓存是**不带账号**的（课名、讲师、封面、课时数是公共信息）。
     所以写进去之前把个人进度清掉 —— 否则甲学到 60% 之后，乙在同一台设备登录，
     首屏拿到的初始值就是甲的 60%（按身份重算要等挂载后的 effect 才跑）。
     进度归 amas_course_progress:user:<id>，见 services/courseProgressStore。 */
  useEffect(() => {
    try {
      localStorage.setItem('amas_courses', JSON.stringify(stripProgressForCache(allCourses)));
      /* 「这份缓存来自学院服务器」这一笔，绑在**它真的写进去**这一刻 ——
         不在拿到响应的当场写。中间还隔着 listMyProgress() 与 setAllCourses()，
         那两步没走到（换人 / 抛错 / 卸载）或者这里写不下（配额满），
         缓存里还是原来那份内置示例，而那一笔却会让下次开机把它说成
         「上次在线存下的学院目录」（监督 d901 代码审查指出）。 */
      if (catalogLandedRef.current) {
        markCatalogFromServer();
        catalogLandedRef.current = false;
      }
    } catch { /* 存不下就算了：目录下次照样能从服务端拿 —— 那一笔也就不记 */ }
  }, [allCourses]);

  // One-time migration: move legacy inline base64 course thumbnails out of
  // localStorage and into IndexedDB. Gated by a flag so it runs at most once.
  useEffect(() => {
    try {
      if (localStorage.getItem('amas_course_images_migrated') === '1') return;
    } catch { return; }
    let cancelled = false;
    (async () => {
      try {
        const { putImageDataURI } = await import('./services/imageStore');
        let changed = false;
        const next = await Promise.all(allCourses.map(async (c) => {
          if (!c.thumbnailImageId && typeof c.thumbnail === 'string' && c.thumbnail.startsWith('data:image/')) {
            const id = await putImageDataURI(c.thumbnail);
            if (id) { changed = true; return { ...c, thumbnailImageId: id, thumbnail: '' }; }
          }
          return c;
        }));
        if (cancelled) return;
        if (changed) setAllCourses(next);
        try { localStorage.setItem('amas_course_images_migrated', '1'); } catch {}
      } catch (err) {
        console.warn('[App] course image migration failed:', err);
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Boot-time fetch: when the backend is configured, replace `allCourses`
  // with the server catalog (localStorage is the offline cache). We then
  // fetch per-user progress and merge it in so each course displays this
  // user's progress rather than zeroed defaults. An empty / failed response
  // keeps the existing local list — mirroring the announcements pattern.
  /* 依赖 currentUserId：**换个人登录就要重新加载一次**。
     原来依赖数组是 `[]` —— 一辈子只跑一次。于是甲退出、乙在同一个 App 实例里登录
     （App 本身不会重挂），乙的目录与服务端进度**从来没人去取**：乙在别的设备上学的
     进度，这台设备上永远看不到，除非把 App 整个重开。
     实测见 tests/components/appAccountSwitchBoot.test.tsx（走真实的退出 / 登录 UI）。
     没有身份时不发请求；换人时上一次的响应由 cancelled + owner 两道一起挡掉。 */
  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
    (async () => {
      /* 这两个请求带的是**发起时那个账号**的登录态。响应是异步的，回来时可能已经
         换了人 —— 那一刻若照常读写「当前」那一桶，就是把甲的服务端进度合进乙的
         本机桶、并贴到乙的屏幕上（实测见
         tests/components/appCourseBootIdentity.test.tsx）。所以发起时记下身份，
         回来先核一次；不是同一个人就整条响应作废。 */
      const owner = getScopedIdentity();
      try {
        const res = await listCourses();
        if (cancelled || getScopedIdentity() !== owner) return;
        /* 没拿到目录时列表并不空着 —— 首屏回落到缓存或内置示例课。
           那就必须说清现在看的是什么（界面见 CoursesView 顶部那条），
           而不是让学员对着一屏示例课以为那是学院课程。 */
        if (failed(res)) { setCourseCatalog(catalogAfterFailure(res.reason)); return; }
        const remote = res.data;
        /* 空目录是**服务端给的实情**，不是失败 —— 但也别把屏幕上那份说成 server：
           这里**不清空列表**（那会把这台设备上原有的课程一并抹掉），
           所以看到的仍是本机那份，如实标成 server-empty 由界面说明。 */
        if (remote.length === 0) { setCourseCatalog(catalogServerEmpty()); return; }
        /* 进度取不到不等于目录没拿到：单独接住，别让它把目录说成加载失败。
           取不到时屏幕上贴的是本机那份 —— 可能比账号里的旧，所以要告诉课程页说一声（C-018）。 */
        let myProgress: unknown = {};
        try {
          const pr = await listMyProgress();
          if (failed(pr)) { myProgress = {}; setProgressFailed(true); }
          else { myProgress = pr.data; setProgressFailed(false); }
        } catch { myProgress = {}; setProgressFailed(true); }
        if (cancelled || getScopedIdentity() !== owner) return;
        /* 本机那份 + 服务端那份先合（各取进度多的一个）——这一步有 I/O 和写盘，
           必须留在 updater 外面（updater 要纯，而且并发下可能跑两次）。 */
        const base = mergeProgress(readCourseProgress(), myProgress as ProgressMap);
        /* 合并结果写回本机 —— 里面可能有**服务端更靠前**的那几门课，不写回的话
           下次离线打开又回到旧的那份。写不成只记日志：那种情况下服务端仍有那份，
           没有东西会丢。

           ⚠ 已知边界（如实记下，界面上不许把它说成已经保住了）：
           这里写回的 `base` 只含**本机 + 服务端**两份。如果屏幕上那份更新、
           而它当时落盘失败（配额满 / 隐私模式），这一步**不会**把它补写进去 ——
           它仍然只活在这次会话里，重开就没了。CourseProgressNotice 对那种情况
           说的是「这次的进度没能记到这台设备上：设备上还是上一次那份」，
           没有扩大承诺；不要因为有了这次写回就改口。 */
        /* 写回也带上发起时的身份：那一层自己再核一次，换人了就不写。 */
        if (!writeCourseProgressMap(base, owner)) {
          console.warn('[App] 合并后的学习进度没能写回本机');
        }
        /* 再跟**屏幕上当下那份**合，而且在 updater 里拿 prev —— 不用 ref。
           实测（tests/components/courseBootScheduling.test.tsx）：非离散更新
           （定时器 / 异步回调里 setState）时，更新 ref 的那个 effect 还排在调度器
           的宏任务上，而响应的 .then 是微任务，先跑；那一刻读 ref 就会把屏幕上
           刚学的 3 节顶回 1 节 —— 本机落盘又恰好失败时，那份进度就只剩屏幕这一份。
           updater 拿的是提交序里最新的那份，没有这个窗口。 */
        /* 这一份真的要贴上屏幕了，缓存 effect 写成功之后才记「来自学院服务器」。 */
        catalogLandedRef.current = true;
        setAllCourses(prev => applyProgressToCourses(
          remote,
          mergeProgress(progressFromCourses(prev), base),
        ));
        /* 标成 server 也放在这里：上一版在两个 await 之前就标了，
           中间任何一步没走到，屏幕上还是旧列表却已经没有任何提示。 */
        setCourseCatalog({ source: 'server' });
      } catch (err) {
        console.warn('[App] listCourses failed:', err);
        if (!cancelled && getScopedIdentity() === owner) {
          setCourseCatalog(catalogAfterFailure('network'));
        }
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId, catalogReload]);

  const unreadCount = conversations.reduce((acc, curr) => acc + (curr.unread || 0), 0);

  const showToast = (msg: string) => {
    setShowToastMsg(msg);
    setTimeout(() => setShowToastMsg(null), 3000);
  };

  const handleLogin = (userData: any) => {
    try {
      localStorage.setItem('amas_current_user', JSON.stringify(userData));
    } catch (e) {}
    setCurrentUser(userData);
    setIsLoggedIn(true);
    const greeting = userData.role === 'admin'
      ? t('toast.adminWelcome', { name: userData.name })
      : t('toast.welcomeBack', { name: userData.name });
    showToast(greeting);
  };

  const handleLogout = () => {
    // Fire-and-forget server-side revocation. We don't await it — the
    // user shouldn't see the auth screen flash a spinner just to log out,
    // and the local tokens are cleared inside apiLogout() either way.
    apiLogout().catch(() => { /* noop */ });
    try {
      localStorage.removeItem('amas_current_user');
    } catch (e) {}
    setIsLoggedIn(false);
    setCurrentUser(null);
    setCurrentView(ViewState.HOME);
    showToast(t('toast.logoutSuccess'));
  };

  const handleShareToFeed = (room: Room, comment: string) => {
    const newPost: CommunityPost = {
        id: `share-${Date.now()}`,
        userId: 'me',
        /* 没有身份信息时用「我」—— 原来兜底到 MOCK_USER（「张神学生」），
           于是这条分享会署一个不存在的人的名字。 */
        userName: currentUser?.name || '我',
        userAvatar: currentUser?.avatar || initialAvatar(currentUser?.id || 'me', currentUser?.name || '我'),
        userRole: currentUser?.degree || '',
        content: comment || `邀请大家来【${room.label}】一起交通！`,
        timestamp: '刚刚',
        likes: 0,
        comments: 0,
        likedByMe: false,
        likedByUsers: [],
        category: 'share',
        connectionStatus: 'none',
        sharedRoom: room
    };
    setPosts([newPost, ...posts]);
    showToast("已分享到校友圈");
  };

  // Optimistic + backend-sync + revert. We update local state synchronously
  // so the UI feels instant, then mirror the change to the backend. On a
  // backend success we replace the temp record with the canonical server
  /* 原来的注释说「失败就把本地改动留着，下次启动拉取会自动对齐」。
     在这个部署里那个理由不成立：目录写路径是**永久停用**的 501，
     不是偶发失败 —— 留着只会让管理员以为改好了，然后在某次重启后
     悄无声息地消失。现在失败即刻还原并说明。 */
  const handleUpdateCourse = (updatedCourse: Course) => {
    const before = allCourses;
    setAllCourses(prev => prev.map(c => c.id === updatedCourse.id ? updatedCourse : c));
    (async () => {
      try {
        const server = await apiUpdateCourse(updatedCourse.id, {
          title: updatedCourse.title,
          instructor: updatedCourse.instructor,
          category: updatedCourse.category,
          level: updatedCourse.level,
          thumbnail: updatedCourse.thumbnail,
          thumbnailImageId: updatedCourse.thumbnailImageId ?? null,
          totalLessons: updatedCourse.totalLessons,
        });
        if (failed(server)) {
          /* 这个部署里 PATCH /api/courses/:id **是故意停用的**
             （501 CATALOG_MUTATION_UNSUPPORTED，理由见 backend/src/routes/courses.ts
             文件头：目录已 canonical 在 Postgres，必填列没有客户端对应物）。
             原来这里是 `if (!server) return;` —— 静默把本地改动留着，
             管理员以为目录改好了，而**别人看到的还是原样**。
             现在撤回本地改动并如实说，不制造改成功的假象。

             但「停用」只是失败原因之一：503（数据面没配）、403（没权限）、
             连不上，都会走到这里。原来一律说成「目录由 canonical 接管」，
             那在后两种情况下是**编的**。按实际原因分开说。 */
          setAllCourses(before);
          showToast(server.reason === 'not-supported'
            ? '课程目录改不了：这个部署里目录由 canonical 目录接管，App 这边的修改不会生效'
            : `${failureMessage(server.reason, '修改课程')}本地改动已还原。`);
          return;
        }
        // Server response omits per-user progress fields — keep the local
        // progress numbers so we don't wipe them out during a meta edit.
        setAllCourses(prev => prev.map(c => c.id === updatedCourse.id
          ? { ...server.data, progress: updatedCourse.progress, completedLessons: updatedCourse.completedLessons }
          : c));
      } catch (err) {
        console.warn('[App] updateCourse sync failed:', err);
        setAllCourses(before);
        showToast('课程目录没能保存，已还原');
      }
    })();
  };

  const handleAddCourse = (newCourse: Course) => {
    setAllCourses(prev => [newCourse, ...prev]);
    (async () => {
      try {
        const server = await apiCreateCourse({
          title: newCourse.title,
          instructor: newCourse.instructor,
          category: newCourse.category,
          level: newCourse.level ?? '',
          thumbnail: newCourse.thumbnail,
          thumbnailImageId: newCourse.thumbnailImageId,
          totalLessons: newCourse.totalLessons,
        });
        if (failed(server)) {
          /* POST /api/courses 同样是停用的 501。原来静默把本地那条留在列表里，
             那是一门**只有自己看得见的课**，别人打开 App 根本没有。
             同样地，503 / 403 / 连不上不是「被 canonical 接管」，分开说。 */
          setAllCourses(prev => prev.filter(c => c.id !== newCourse.id));
          showToast(server.reason === 'not-supported'
            ? '课程没能加进目录：这个部署里目录由 canonical 目录接管'
            : `${failureMessage(server.reason, '新增课程')}列表已还原。`);
          return;
        }
        // Swap the optimistic record (with our local `new-${ts}` id) for the
        // server's canonical record (real UUID + createdAt). Keep the local
        // progress fields since the server doesn't return them.
        setAllCourses(prev => prev.map(c => c.id === newCourse.id
          ? { ...server.data, progress: newCourse.progress, completedLessons: newCourse.completedLessons }
          : c));
      } catch (err) {
        console.warn('[App] createCourse sync failed:', err);
        setAllCourses(prev => prev.filter(c => c.id !== newCourse.id));
        showToast('课程没能加进目录，已还原');
      }
    })();
  };

  const handleToggleFavorite = (courseId: string) => {
    /*
     * 落盘与提示都放在**事件处理里**，不放进 setState 的 updater。
     *
     * updater 必须是纯函数：React 可能重复调用它（StrictMode 下就会），
     * 而 showToast 会去改别的 state —— 放在里面等于在渲染期做副作用，
     * 还可能弹两次。上一版把落盘塞进 updater 时那句「只写 localStorage、
     * 不调别的组件的 setState」还成立，加了提示之后就不成立了。
     * （监督在 a135211 上点名。）
     *
     * 成功不弹提示 —— 收藏是个轻动作，每次都弹太吵（这条决定保留）。
     * 失败要说，而且说法必须对**两个方向**都成立：见
     * services/courseFavorites.ts 的 FAVORITE_SAVE_FAILED_MESSAGE。
     */
    const next = favoriteCourseIds.includes(courseId)
      ? favoriteCourseIds.filter(id => id !== courseId)
      : [...favoriteCourseIds, courseId];
    setFavoriteCourseIds(next);
    const saved = saveCourseFavorites(currentUser?.id, next);
    if (!saved.persisted) showToast(FAVORITE_SAVE_FAILED_MESSAGE);
  };

  const handleCourseClick = (courseId: string) => {
    setSelectedCourseId(courseId);
  };

  // Per-user lesson progress. Updates the local course immediately (so cards
  // and the profile "我的学习" reflect it in-session) and persists to the
  // backend via the per-user progress endpoint. NOT the admin course PATCH.
  const handleCourseProgress = (courseId: string, progress: number, completedLessons: number) => {
    setAllCourses(prev => prev.map(c => c.id === courseId ? { ...c, progress, completedLessons } : c));
    /* 先记在这台设备上（按账号分桶）。在这之前进度只活在 state 里：没配后端 /
       连不上时，标记完成重开 App 就全部归零 —— 学习进度记录是答应学员的事，
       不能只在联网时才算数。
       **返回值要带下去**：只看「本机有没有这门课的记录」不能证明这一次存成了
       （旧的还在、这次写失败，那条记录不是这一次的）。 */
    const owner = getScopedIdentity();
    const localSaved = saveCourseProgress(courseId, progress, completedLessons, owner);
    /* 本机这条也要有状态与补救：没配后端 / 没登录时 syncTracker 根本不跑，
       写失败原来一个字都不说；配了后端时「重试保存进度」也只重推服务端。
       记下这一次（连同发起时的身份），界面才说得准、也才有得补写。 */
    recordLocalSave(courseId, progress, completedLessons, owner, localSaved);
    /* 原来是 `apiSetCourseProgress(...).catch(...)` —— 那个函数失败时返回 null、
       **从来不抛**，所以那个 catch 一次都没执行过，进度没存上去是完全无声的。
       而这里没有本机持久化：进度只在 state 里，启动时从 listMyProgress() 重灌，
       失败之后重开 App 就回到上次保存的位置。现在交给带反馈的同步层，
       失败由 CourseProgressNotice 说一句并给重试。 */
    void pushCourseProgress(courseId, progress, completedLessons, undefined, localSaved);
  };

  const handleChatClick = (contactId?: string) => {
    if (contactId) {
      setSelectedChatId(contactId);
      setConversations(prev => prev.map(c => {
          if (c.id === contactId) return { ...c, unread: 0 };
          return c;
      }));
    }
    setCurrentView(ViewState.CHAT);
  };

  const handleBackToHome = () => {
    if (selectedCourseId) {
      setSelectedCourseId(null);
    } else if (currentView === ViewState.CHAT) {
      setCommunityTab('directory');
      setCurrentView(ViewState.COMMUNITY);
      setSelectedChatId(null);
    } else if (currentView === ViewState.COLLEGE_OVERVIEW || currentView === ViewState.ALL_ANNOUNCEMENTS || currentView === ViewState.COOPERATION || currentView === ViewState.COURSE_PATH || currentView === ViewState.COURSE_TRIAL || currentView === ViewState.CUSTOM_THEOLOGY) {
      setCurrentView(ViewState.HOME);
    } else if (currentView === ViewState.POCKET_THEOLOGY) {
      setCurrentView(ViewState.COURSES);
    }
  };

  /*
   * Android 硬件返回键。
   *
   * 在此之前 App 没有注册 backButton 监听，而 @capacitor/app 的默认实现是
   * 「能 goBack 就 goBack，否则什么都不做」；本 App 是 ViewState 驱动的单页、
   * 从不 pushState，canGoBack() 恒为 false —— 返回键因此在每个页面都是死键。
   *
   * 语义交给纯函数 resolveBack（可穷举单测），这里只负责把判定结果执行掉。
   * 只有「首页 + 什么浮层都没开」才真的退出 App。
   */
  useEffect(() => pushBackHandler(() => {
    const action = resolveBack({
      view: currentView,
      courseDetailOpen: selectedCourseId !== null,
      userProfileOpen: viewingUserProfile !== null,
      voiceRoomOpen: activeVoiceRoom !== null,
      voiceRoomMinimized: isRoomMinimized,
    });
    switch (action.type) {
      case 'closeVoiceRoom': setActiveVoiceRoom(null); return true;
      case 'closeUserProfile': setViewingUserProfile(null); return true;
      case 'closeCourseDetail': setSelectedCourseId(null); return true;
      case 'goView':
        if (action.communityTab) setCommunityTab(action.communityTab);
        setCurrentView(action.view);
        return true;
      case 'exit':
      default:
        // 不消费 —— 交回 Capacitor 默认处理（在首页按返回本就该能退出）。
        return false;
    }
  }), [currentView, selectedCourseId, viewingUserProfile, activeVoiceRoom, isRoomMinimized]);

  // Splash on cold start
  if (showSplash) {
    return <SplashView onFinish={() => setShowSplash(false)} />;
  }

  // Render Login/Register if not logged in
  if (!isLoggedIn) {
    return (
       <div className="bg-slate-50 min-h-screen relative max-w-md mx-auto shadow-2xl overflow-hidden flex flex-col">
          {showToastMsg && (
            <div className="fixed top-10 left-1/2 -translate-x-1/2 bg-slate-800 text-white px-4 py-2 rounded-full text-xs font-bold shadow-lg z-[100] animate-fade-in flex items-center">
                <CheckCircle size={14} className="mr-2 text-emerald-400"/>
                {showToastMsg}
            </div>
          )}
          <AuthView onLogin={handleLogin} />
       </div>
    );
  }

  return (
    <div className="bg-slate-50 min-h-screen relative max-w-md mx-auto shadow-2xl overflow-hidden flex flex-col">
      {/* Voice Room Overlay — lazy-loaded; show themed loader while chunk fetches */}
      {activeVoiceRoom && (
        <Suspense fallback={<VoiceRoomLoadingFallback />}>
          <VoiceRoomOverlay
            currentUserId={currentUserId}
            activeVoiceRoom={activeVoiceRoom}
            isRoomMinimized={isRoomMinimized}
            setIsRoomMinimized={setIsRoomMinimized}
            setActiveVoiceRoom={setActiveVoiceRoom}
            isMicOn={isMicOn}
            setIsMicOn={setIsMicOn}
            showToast={showToast}
            contacts={INITIAL_CONTACTS}
            conversations={conversations}
            initialChats={[]}
            onUpdateRoom={(updatedRoom) => {
               if (myRoom && updatedRoom.id === myRoom.id) setMyRoom(updatedRoom);
               setActiveVoiceRoom(updatedRoom);
            }}
            onShareToFeed={handleShareToFeed}
            onEndRoom={() => {
               setMyRoom(null);
               setActiveVoiceRoom(null);
               showToast(t('toast.roomEnded'));
            }}
            onViewProfile={(u) => setViewingUserProfile(u)}
            onChat={(id) => handleChatClick(id)}
          />
        </Suspense>
      )}

      {/* Global User Profile Modal */}
      {viewingUserProfile && (
        <UserProfileModal 
          user={viewingUserProfile}
          onClose={() => setViewingUserProfile(null)}
          onChat={(id) => {
             setViewingUserProfile(null);
             handleChatClick(id);
          }}
          onViewFeed={() => {
             // The global modal has no per-user feed overlay (that lives in
             // CommunityView), so route to the community tab instead.
             setViewingUserProfile(null);
             setCurrentView(ViewState.COMMUNITY);
          }}
        />
      )}

      {/* Global Toast */}
      {showToastMsg && (
         <div className="fixed top-20 left-1/2 -translate-x-1/2 bg-slate-800 text-white px-4 py-2 rounded-full text-xs font-bold shadow-lg z-[100] animate-fade-in flex items-center">
            <CheckCircle size={14} className="mr-2 text-emerald-400"/>
            {showToastMsg}
         </div>
      )}

      {/* Local-mode notice — self-gating; only shows when no backend is configured. */}
      <OfflineNotice />

      {/* Main Content Switch */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {selectedCourseId ? (
          <Suspense fallback={<ViewLoadingFallback />}>
            <CourseDetailView
              course={allCourses.find(c => c.id === selectedCourseId) || allCourses[0]}
              onUpdateCourse={handleUpdateCourse}
              onBack={() => setSelectedCourseId(null)}
              isFavorite={favoriteCourseIds.includes(selectedCourseId)}
              onToggleFavorite={() => handleToggleFavorite(selectedCourseId)}
              userRole={currentUser?.role}
              onProgressChange={handleCourseProgress}
              currentUserId={currentUserId}
            />
          </Suspense>
        ) : (
          <>
            {/* Top-level Sub-views that handle their own internal scrolling/layout */}
            {currentView === ViewState.CHAT ? (
              <Suspense fallback={<ViewLoadingFallback />}>
                <ChatView
                  onBack={handleBackToHome}
                  initialChatId={selectedChatId}
                  currentUserId={currentUserId}
                  onJoinRoom={(room) => {
                      setActiveVoiceRoom(room);
                      setIsRoomMinimized(false);
                  }}
                  onCourseClick={handleCourseClick}
                  /* 聊天里的「学术提问」把人带到图书馆那个**已经存在**的 AI 牧者，
                     不在聊天里再搭一套问答。离开聊天时顺手清掉 selectedChatId，
                     否则下次进聊天还会弹回上一个会话。 */
                  onOpenLibrary={() => {
                      setSelectedChatId(null);
                      setCurrentView(ViewState.LIBRARY);
                  }}
                />
              </Suspense>
            ) : currentView === ViewState.COLLEGE_OVERVIEW ? (
              <Suspense fallback={<ViewLoadingFallback />}>
                <CollegeView
                  onBack={() => { setPendingCollegeItem(null); handleBackToHome(); }}
                  initialItem={pendingCollegeItem}
                />
              </Suspense>
            ) : currentView === ViewState.COOPERATION ? (
              <Suspense fallback={<ViewLoadingFallback />}>
                <CooperationView onBack={handleBackToHome} />
              </Suspense>
            ) : currentView === ViewState.POCKET_THEOLOGY ? (
              <Suspense fallback={<ViewLoadingFallback />}>
                <PocketTheologyView onBack={handleBackToHome} />
              </Suspense>
            ) : currentView === ViewState.CUSTOM_THEOLOGY ? (
              <Suspense fallback={<ViewLoadingFallback />}>
                <CustomTheologyView onBack={handleBackToHome} courses={allCourses} onCourseClick={handleCourseClick} user={currentUser} />
              </Suspense>
            ) : currentView === ViewState.COURSE_TRIAL ? (
              <Suspense fallback={<ViewLoadingFallback />}>
                <TrialCoursesView courses={allCourses} onBack={handleBackToHome} onCourseClick={handleCourseClick} />
              </Suspense>
            ) : currentView === ViewState.COURSE_PATH ? (
              <Suspense fallback={<ViewLoadingFallback />}>
                <CoursePathView onBack={handleBackToHome} focusTier={coursePathTier} />
              </Suspense>
            ) : currentView === ViewState.ALL_ANNOUNCEMENTS ? (
              <Suspense fallback={<ViewLoadingFallback />}>
                <AnnouncementsView
                  onBack={handleBackToHome}
                  newsItems={newsItems}
                  setNewsItems={setNewsItems}
                  showToast={showToast}
                  userRole={currentUser?.role}
                  feedStatus={newsStatus}
                  onReload={() => { void loadAnnouncements(); }}
                />
              </Suspense>
            ) : (
              /* Standard Dashboard/Tab Views — Navigation stays mounted; only
                 the inner <main> suspends so tab switches don't flash the bar */
              <div className="flex-1 flex flex-col overflow-hidden">
                <main ref={mainRef} className="flex-1 overflow-y-auto scrollbar-hide">
                  <Suspense fallback={<ViewLoadingFallback />}>
                    {currentView === ViewState.HOME && (
                      <Dashboard
                        onViewChange={setCurrentView}
                        onOpenCollegeItem={handleOpenCollegeItem}
                        onOpenCoursePath={openCoursePath}
                        newsItems={newsItems}
                        setNewsItems={setNewsItems}
                        newsStatus={newsStatus}
                        onReloadNews={() => { void loadAnnouncements(); }}
                        courses={allCourses}
                        /* 课程目录是哪来的 —— 全局搜索要据此交代「现在搜的是什么」。 */
                        catalog={courseCatalog}
                        onCourseClick={handleCourseClick}
                        tierCounts={{
                          '证书': allCourses.filter(c => !c.level).length,
                          '学士': allCourses.filter(c => c.level === AcademicLevel.BTH).length,
                          '硕士': allCourses.filter(c => c.level === AcademicLevel.MDIV || c.level === AcademicLevel.MPTH).length,
                          '博士': allCourses.filter(c => c.level === AcademicLevel.DMIN || c.level === AcademicLevel.PHD).length,
                        }}
                      />
                    )}
                    {currentView === ViewState.COURSES && (
                      <CoursesView
                        courses={allCourses}
                        catalog={courseCatalog}
                        progressFailed={progressFailed}
                        onReloadCatalog={() => setCatalogReload(k => k + 1)}
                        /* 学位课程的「申请学习」只能把人送到真正的报名入口 ——
                           课程这边没有任何报名通道（见 CoursesView 里那段说明）。 */
                        onOpenAdmission={() => handleOpenCollegeItem('入学申请表')}
                        onAddCourse={handleAddCourse}
                        onUpdateCourse={handleUpdateCourse}
                        favoriteCourseIds={favoriteCourseIds}
                        onToggleFavorite={handleToggleFavorite}
                        onCourseClick={handleCourseClick}
                        onOpenPocketTheology={() => setCurrentView(ViewState.POCKET_THEOLOGY)}
                        onOpenCustomTheology={() => setCurrentView(ViewState.CUSTOM_THEOLOGY)}
                        userRole={currentUser?.role}
                      />
                    )}
                    {currentView === ViewState.COMMUNITY && (
                      <CommunityView
                        activeVoiceRoom={activeVoiceRoom}
                        setActiveVoiceRoom={setActiveVoiceRoom}
                        isRoomMinimized={isRoomMinimized}
                        setIsRoomMinimized={setIsRoomMinimized}
                        isMicOn={isMicOn}
                        setIsMicOn={setIsMicOn}
                        myRoom={myRoom}
                        setMyRoom={setMyRoom}
                        posts={posts}
                        setPosts={setPosts}
                        onChatClick={handleChatClick}
                        initialTab={communityTab}
                        unreadCount={unreadCount}
                        currentUserId={currentUserId}
                        /* 署名用真实身份 —— 这一屏原来一律用 MOCK_USER，
                           于是用户发的动态、写的评论都署了「张神学生」。 */
                        currentUserProfile={currentUser}
                        conversations={conversations}
                        setConversations={setConversations}
                      />
                    )}
                    {currentView === ViewState.LIBRARY && (
                      <LibraryView />
                    )}
                    {currentView === ViewState.PROFILE && (
                      <ProfileView favoriteCourseIds={favoriteCourseIds} onLogout={handleLogout} user={currentUser} courses={allCourses} onNavigate={setCurrentView} onOpenCourse={handleCourseClick} />
                    )}
                  </Suspense>
                </main>

                {/* Navigation Bar for tabs */}
                <Navigation
                  currentView={currentView}
                  onViewChange={(view) => {
                    setCurrentView(view);
                    if (view === ViewState.COMMUNITY) setCommunityTab('rooms');
                  }}
                  unreadCount={unreadCount}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default App;
