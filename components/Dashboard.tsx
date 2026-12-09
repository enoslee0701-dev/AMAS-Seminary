import React, { useEffect, useRef, useState } from 'react';
import { SCHOOL } from '../content/school';
import {
  Search, ChevronRight, BookOpen, GraduationCap, Handshake,
  Sparkles, Landmark, Megaphone,
  PlayCircle, Headset, Church
} from 'lucide-react';
import { ViewState, NewsItem, Course, TheologyCategory, AcademicLevel } from '../types';
import { STOCK_PHOTOS } from '../services/stockPhotos';
import { courseThumbnail } from '../services/imageFallback';
import { readGrowthRole, archImg, ARCHETYPES_BASE } from '../services/growthArchetypes';
import { CATALOG_TOTAL } from '../services/catalog';
import { describeFeed, emptyFeedText, type FeedStatus } from '../services/newsFeed';
import { readLibraryCache } from '../services/libraryCatalogCache';
import { features } from '../services/features';
import { prefersReducedMotion } from '../services/motion';
import type { CourseCatalogState } from '../services/courseCatalogSource';
import type { ProgramTier } from './College/programData';

const AIServiceChat = React.lazy(() => import('./AIServiceChat'));
const GlobalSearch = React.lazy(() => import('./GlobalSearch'));

// Lazy bridge to Capacitor StatusBar — no-op in plain web preview, real call in iOS shell.
// Param is the desired STATUS-BAR TEXT color. Capacitor's Style enum is named by the
// BACKGROUND tone instead, so we invert: light text = Style.Dark, dark text = Style.Light.
const setStatusBar = async (textColor: 'light' | 'dark') => {
  try {
    const mod = await import('@capacitor/status-bar');
    await mod.StatusBar.setStyle({
      style: textColor === 'light' ? mod.Style.Dark : mod.Style.Light,
    });
  } catch {
    /* not running inside Capacitor */
  }
};

/** 首页统一的板块标题：左 17px 粗体标题，右 13px 灰色动作链接。所有板块必须使用它。 */
const SectionHeader: React.FC<{ title: string; action?: string; onAction?: () => void }> = ({ title, action, onAction }) => (
  <div className="flex items-center justify-between" style={{ marginBottom: 10, paddingLeft: 4, paddingRight: 4 }}>
    <h3
      style={{
        fontFamily: '"PingFang SC", -apple-system, "Helvetica Neue", sans-serif',
        fontSize: 17, fontWeight: 700, lineHeight: '24px', color: 'rgb(var(--fg-slate-800))', margin: 0,
      }}
    >
      {title}
    </h3>
    {action && (
      /* 13px 纯文字入口实测只有 66×20。padding 撑到 44，再用等量负 margin
         把布局高度还原 —— 视觉一模一样。上下不对称是量过的：
         向上 16px 落在各 section 之间 22px 的间距里，
         向下 8px 落在本行自己 10px 的 marginBottom 里，都碰不到可点元素。
         一处改动覆盖首页全部六个「查看全部 / 了解更多 / 全部服务 / 进入图书馆」。 */
      <button
        onClick={onAction}
        className="flex items-center hover:text-blue-700 transition-colors active:scale-95"
        style={{
          fontFamily: '"PingFang SC", -apple-system, sans-serif', fontSize: 13, fontWeight: 400, color: 'rgb(var(--fg-slate-600))',
          minHeight: 44,
          marginTop: -16, paddingTop: 16,
          marginBottom: -8, paddingBottom: 8,
        }}
      >
        {action} <ChevronRight size={14} strokeWidth={2} />
      </button>
    )}
  </div>
);

interface DashboardProps {
  onViewChange: (view: ViewState) => void;
  onOpenCollegeItem?: (item: string) => void;
  /** Open the 课程路径 page; pass a tier to deep-link to that tier's detail. */
  onOpenCoursePath?: (tier?: ProgramTier) => void;
  newsItems: NewsItem[];
  setNewsItems: (items: NewsItem[]) => void;
  /**
   * 上面那份 newsItems 是哪来的。不传就什么都不声张 —— 老调用方
   * 不会凭空多出一条来源提示。与公告页共用同一份措辞实现，
   * 见 services/newsFeed.ts。
   */
  newsStatus?: FeedStatus;
  /** 课程目录是哪来的（传给全局搜索用，services/courseCatalogSource）。 */
  catalog?: CourseCatalogState;
  /** 重新拉取公告；没有就不显示重试入口。 */
  onReloadNews?: () => void;
  /** Full course catalog + click handler for the global search overlay. */
  courses?: Course[];
  onCourseClick?: (courseId: string) => void;
  /** Live course count per degree tier, shown on the 课程路径 cards. */
  tierCounts?: Partial<Record<ProgramTier, number>>;
}

// Local stock-image data URIs — work offline and don't hit the Unsplash /
// picsum CDNs (often slow or blocked in mainland China).
const FEATURED_1 = STOCK_PHOTOS.bibleLight;
const FEATURED_2 = STOCK_PHOTOS.books;

const SAMPLE_PICKS = [
  { title: '2026 春季推荐书单', sub: '教务长精选 · 12 册', tag: '书单' },
  { title: '系统神学课程讲义', sub: '陈永信 教授 · 名师课件', tag: '讲义' },
  { title: '早期教父著作集', sub: '神学典籍 · 中英对照', tag: '经典' },
];

type HeroSlide =
  | { type: 'image'; src: string; alt: string }
  | { type: 'card'; bg: string; overline: string; title: string; sub: string; cta: string; action: 'admissions' | 'courses' | 'live' };

const heroSlides: HeroSlide[] = [
  {
    type: 'image',
    src: '/hero-header.jpg',
    alt: 'AMAS 亚洲宣教神学院',
  },
  {
    type: 'card',
    bg: STOCK_PHOTOS.lectureHall,
    overline: '2026 SPRING ADMISSIONS',
    title: '2026 春季招生',
    sub: '装备生命，回应主的呼召',
    cta: '查看招生简章',
    action: 'admissions',
  },
  {
    type: 'card',
    bg: STOCK_PHOTOS.study,
    overline: 'OPEN LECTURE SERIES',
    title: '开放公开课',
    sub: '名师免费试听 · 神学根基系列',
    cta: '免费试听',
    action: 'courses',
  },
  {
    type: 'card',
    bg: STOCK_PHOTOS.worship,
    overline: 'LIVE & ONLINE',
    title: '在线直播课堂',
    sub: '每周三晚 · 牧者专题分享',
    cta: '预约听课',
    action: 'live',
  },
];

const Dashboard: React.FC<DashboardProps> = ({ onViewChange, onOpenCollegeItem, onOpenCoursePath, newsItems, newsStatus, onReloadNews, tierCounts, courses = [], onCourseClick, catalog }) => {
  // AI customer-service overlay (opened from the floating 咨询 button).
  const [showAIChat, setShowAIChat] = useState(false);
  /* 首页那三条公告的来源提示 —— 与公告页同一份实现 */
  const newsNotice = describeFeed(newsStatus);
  // 定制化神学板块右侧的角色卡自动轮播（每次前进一张，三张成扇形）
  const [archIdx, setArchIdx] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const t = setInterval(() => setArchIdx(i => (i + 1) % ARCHETYPES_BASE.length), 2600);
    return () => clearInterval(t);
  }, []);
  // Global app search overlay (opened from the navbar search button).
  const [showSearch, setShowSearch] = useState(false);

  // Scrolled past hero → show compact sticky navbar.
  const [scrolled, setScrolled] = useState(false);
  // Hero carousel — transform-based (no scroll container, no rubber-banding)
  const [slideIdx, setSlideIdx] = useState(0);
  const userPausedUntilRef = useRef<number>(0);
  const touchStartXRef = useRef<number>(0);
  const touchStartYRef = useRef<number>(0);
  const touchActiveRef = useRef<boolean>(false);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const t = setInterval(() => {
      if (Date.now() < userPausedUntilRef.current) return;
      setSlideIdx((i) => (i + 1) % heroSlides.length);
    }, 4000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    // Threshold: roughly past the hero's title block. Hero is ~ 320–380px tall.
    const threshold = 140;
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Status-bar style follows what's currently behind the time/dynamic-island area.
  // Top of dashboard always shows a dark surface (hero or sticky navbar) → Light text.
  // When this view unmounts, restore Dark for light-background views.
  useEffect(() => {
    setStatusBar('light');
    return () => { setStatusBar('dark'); };
  }, []);

  const stats = [
    { icon: BookOpen, value: String(CATALOG_TOTAL), label: '课程', tone: 'navy' as const },
    { icon: Church, value: SCHOOL.stats.churches, label: '教会', tone: 'gold' as const },
    { icon: GraduationCap, value: SCHOOL.stats.students, label: '学员', tone: 'navy' as const },
    { icon: Handshake, value: SCHOOL.stats.branches, label: '分院', tone: 'gold' as const },
  ].filter(s => s.value);

  const growthRole = readGrowthRole();
  const quickEntries = [
    { icon: Landmark, title: '了解学校', sub: '学校介绍详情', view: ViewState.COLLEGE_OVERVIEW },
    { icon: Megaphone, title: '最新公告', sub: '通知与活动', view: ViewState.ALL_ANNOUNCEMENTS },
    { icon: PlayCircle, title: '课程试听', sub: '体验精选课程', view: ViewState.COURSE_TRIAL },
    {
      icon: Sparkles, title: '定制化神学',
      sub: growthRole ? `你的倾向：${growthRole.combined}` : '发现你的 12 项事奉倾向',
      view: ViewState.CUSTOM_THEOLOGY,
    },
  ];

  const coursePaths: { level: string; tier: ProgramTier; cn: string; tone: string; tint: string }[] = [
    { level: '证书课程', tier: '证书', cn: '扎实装备', tone: 'rgb(var(--fg-gold-500))', tint: 'rgb(var(--bg-gold-100))' },
    { level: '学士课程', tier: '学士', cn: '系统学习', tone: 'rgb(var(--fg-navy-900))', tint: 'rgb(var(--bg-navy-100))' },
    { level: '硕士课程', tier: '硕士', cn: '深化装备', tone: 'rgb(var(--fg-plum-700))', tint: 'rgb(var(--bg-plum-100))' },
    { level: '博士课程', tier: '博士', cn: '卓越研究', tone: 'rgb(var(--fg-wine-800))', tint: 'rgb(var(--bg-wine-100))' },
  ];

  /* 上次打开图书馆时拿到的真书目；还没拿到过，正式版就不显示这一栏。 */
  const libraryPicks = React.useMemo(() => {
    const real = (readLibraryCache<{ id: string; title: string; author?: string; type?: string }>()?.books ?? [])
      .slice(0, 3).map(b => ({ title: b.title, sub: b.author ?? '', tag: b.type ?? '图书' }));
    return real.length || !features.samples ? real : SAMPLE_PICKS;
  }, []);

  /**
   * 精选免费公开课。
   *
   * 原本是两张写死的卡：'新约导论' / '系统神学 I'。这两门课**目录里并不存在**，
   * 而且卡片的 onClick 是 `onViewChange(ViewState.COURSES)` —— 用户看见一门
   * 具体的课、点下去却被丢进整份课程列表，还得自己再找一遍。
   *
   * 改为从真实目录里取，保留原本的编辑意图（一门新约书卷、一门神学与思想），
   * 优先取学士（B.Th）这一档；目录还没加载出来时退回原来的静态卡，
   * 那种情况下仍旧只能跳列表（没有真 id 可点）。
   */
  const featured = React.useMemo(() => {
    const list = courses || [];
    const pick = (cat: TheologyCategory) =>
      list.find(c => c.category === cat && c.level === AcademicLevel.BTH)
      || list.find(c => c.category === cat);
    const real = [pick(TheologyCategory.NT), pick(TheologyCategory.THEOLOGY)]
      .filter((c): c is Course => !!c);
    if (real.length < 2 && features.samples) {
      return [
        { id: 'f1', title: '新约导论', instructor: '张路加 教授', cover: FEATURED_1, badge: '新约书卷', real: false },
        { id: 'f2', title: '系统神学 I', instructor: '陈永信 教授', cover: FEATURED_2, badge: '神学与思想', real: false },
      ];
    }
    return real.map((c, i) => ({
      id: c.id,
      title: c.title,
      instructor: c.instructor,
      cover: c.thumbnail || courseThumbnail(c.id, c.category) || (i === 0 ? FEATURED_1 : FEATURED_2),
      badge: c.category as string,
      real: true,
    }));
  }, [courses]);

  return (
    <div className="pb-24 animate-fade-in" style={{ backgroundColor: 'rgb(var(--bg-stone-100))' }}>
      {/* === STICKY COMPACT NAVBAR — slides in once user scrolls past the hero === */}
      <div
        aria-hidden={!scrolled}
        style={{
          position: 'fixed', top: 0, left: 0, right: 0, zIndex: 60,
          paddingTop: 'env(safe-area-inset-top)',
          backgroundColor: 'rgb(var(--bg-navy-900) / .94)',
          backdropFilter: 'saturate(160%) blur(14px)',
          WebkitBackdropFilter: 'saturate(160%) blur(14px)',
          borderBottom: '1px solid rgb(var(--bd-gold-300) / .2)',
          boxShadow: scrolled ? '0 6px 16px rgb(var(--c-slate-900) / .25)' : 'none',
          transform: scrolled ? 'translateY(0)' : 'translateY(-100%)',
          transition: 'transform 0.32s cubic-bezier(0.32, 0.72, 0, 1), box-shadow 0.32s ease',
          willChange: 'transform',
        }}
      >
        <div className="flex items-center" style={{ height: 52, paddingLeft: 14, paddingRight: 14 }}>
          <div
            className="flex items-center justify-center shrink-0"
            style={{
              width: 32, height: 32, borderRadius: '50%',
              backgroundColor: 'rgba(255,255,255,0.06)',
              boxShadow: '0 0 0 1px rgb(var(--c-gold-300) / .28)',
              padding: 2,
            }}
          >
            <img
              src="/amas-crest.png"
              alt=""
              style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: '50%', backgroundColor: 'rgb(var(--bg-white))' }}
            />
          </div>
          <div className="flex items-baseline" style={{ marginLeft: 10, gap: 6 }}>
            <span
              style={{
                fontFamily: '"Cormorant Garamond", Georgia, serif',
                fontSize: 17, fontWeight: 700, lineHeight: '20px',
                color: 'rgb(var(--fg-gold-300))', letterSpacing: '0.4px',
              }}
            >
              AMAS
            </span>
            <span
              style={{
                fontFamily: '"PingFang SC", -apple-system, sans-serif',
                fontSize: 14, fontWeight: 600, lineHeight: '18px',
                color: 'rgb(var(--fg-gold-300))',
              }}
            >
              亚洲宣教神学院
            </span>
          </div>
          <div style={{ flex: 1 }} />
          <button
            aria-label="搜索"
            /* 未滚动时这整条栏被 translateY(-100%) 移到屏幕外、并且 aria-hidden。
               但那两样都**不会**把按钮移出 tab 序：aria-hidden 只摘无障碍树，
               translate 只是视觉位移。结果是键盘用户 Tab 会落进一个看不见、
               屏幕阅读器又不念的按钮（WAI-ARIA 禁止 aria-hidden 子树含可聚焦元素）。
               把 tab 序和这条栏自己的可见性绑在一起。 */
            tabIndex={scrolled ? 0 : -1}
            onClick={() => setShowSearch(true)}
            /* 34×34 的吸顶搜索圈。伪元素把热区补到 46×46，视觉尺寸不动 ——
               这条栏很窄，真把圆圈画成 44 会顶掉院名。 */
            className="relative flex items-center justify-center active:scale-95 transition before:absolute before:-inset-[7px] before:content-['']"
            style={{
              width: 34, height: 34, borderRadius: '50%',
              backgroundColor: 'rgba(255,255,255,0.08)',
              border: '1px solid rgb(var(--bd-gold-300) / .18)',
              color: 'rgb(var(--fg-gold-300))',
            }}
          >
            <Search size={16} strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* Floating search over the hero — hands off to the sticky navbar icon on scroll */}
      <div className="fixed left-0 right-0 max-w-md mx-auto pointer-events-none" style={{ top: 'calc(var(--safe-top) + 10px)', zIndex: 55 }}>
        <button
          aria-label="搜索"
          /* 同上的另一半：滚动后这个按钮 opacity:0 淡出，但 pointer-events:none
             只挡指针、不挡键盘 —— 焦点照样落得上去，按 Enter 还会真的打开搜索。
             与吸顶栏那个对称处理：淡出时同时退出 tab 序与无障碍树。 */
          tabIndex={scrolled ? -1 : 0}
          aria-hidden={scrolled}
          onClick={() => setShowSearch(true)}
          /* 36×36 → 热区 46×46。伪元素继承 button 的 pointer-events，
             所以滚动后这个按钮 pointerEvents:none 时热区一并失效，不会留幽灵。 */
          className="absolute flex items-center justify-center active:scale-95 before:absolute before:-inset-[6px] before:content-['']"
          style={{
            right: 14,
            width: 36, height: 36, borderRadius: '50%',
            backgroundColor: 'rgb(var(--bg-slate-900) / .38)',
            backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid rgb(var(--bd-white) / .35)',
            opacity: scrolled ? 0 : 1,
            pointerEvents: scrolled ? 'none' : 'auto',
            transition: 'opacity 0.25s ease',
          }}
        >
          <Search size={17} color="rgb(var(--fg-white))" strokeWidth={2.2} />
        </button>
      </div>

      {/* === HEADER CAROUSEL === auto-advances every 4s, swipeable, no vertical drag */}
      <header
        className="relative w-full overflow-hidden outline-none"
        role="region"
        aria-roledescription="carousel"
        aria-label={`招生轮播，第 ${slideIdx + 1} / ${heroSlides.length} 页 — 左右方向键切换`}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          userPausedUntilRef.current = Date.now() + 8000;
          setSlideIdx((i) =>
            e.key === 'ArrowRight'
              ? (i + 1) % heroSlides.length
              : (i - 1 + heroSlides.length) % heroSlides.length,
          );
        }}
        style={{
          backgroundColor: 'rgb(var(--bg-navy-900))',
          borderBottomLeftRadius: '50% 12px',
          borderBottomRightRadius: '50% 12px',
          // Taller banner (was 1672/941): shows more of the hero photo and
          // gives the carousel cards breathing room, per design feedback.
          aspectRatio: '1672 / 1130',
          touchAction: 'pan-y',
        }}
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0].clientX;
          touchStartYRef.current = e.touches[0].clientY;
          touchActiveRef.current = true;
          userPausedUntilRef.current = Date.now() + 8000;
        }}
        onTouchEnd={(e) => {
          if (!touchActiveRef.current) return;
          touchActiveRef.current = false;
          const dx = e.changedTouches[0].clientX - touchStartXRef.current;
          const dy = e.changedTouches[0].clientY - touchStartYRef.current;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0) setSlideIdx((i) => (i + 1) % heroSlides.length);
            else setSlideIdx((i) => (i - 1 + heroSlides.length) % heroSlides.length);
          }
        }}
      >
        <div
          className="flex w-full h-full"
          style={{
            transform: `translateX(-${slideIdx * 100}%)`,
            transition: 'transform 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
            willChange: 'transform',
          }}
        >
          {heroSlides.map((s, i) => (
            <div key={i} className="flex-none w-full h-full relative" style={{ flexBasis: '100%' }}>
              {s.type === 'image' ? (
                <img
                  src={s.src}
                  alt={s.alt}
                  className="block w-full h-full select-none pointer-events-none"
                  draggable={false}
                  // 25% horizontal focus: the taller banner center-crops both
                  // sides; biasing left keeps the artwork's own text margin.
                  style={{ objectFit: 'cover', objectPosition: '25% center' }}
                />
              ) : (
                <>
                  <img
                    src={s.bg}
                    alt=""
                    className="absolute inset-0 w-full h-full select-none pointer-events-none"
                    draggable={false}
                    style={{ objectFit: 'cover' }}
                  />
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(120deg, rgb(var(--bg-navy-900) / .94) 0%, rgb(var(--bg-navy-900) / .72) 45%, rgb(var(--bg-navy-900) / .2) 100%)',
                    }}
                  />
                  <div className="absolute inset-0 flex flex-col justify-center px-6">
                    <div
                      className="font-bold tracking-[0.32em]"
                      style={{ fontSize: 12, color: 'rgb(var(--fg-gold-300))', marginBottom: 8 }}
                    >
                      {s.overline}
                    </div>
                    <div
                      className="text-white font-extrabold tracking-tight"
                      style={{ fontSize: 26, lineHeight: '32px' }}
                    >
                      {s.title}
                    </div>
                    <div
                      className="text-white/80"
                      style={{ fontSize: 13, marginTop: 6, marginBottom: 14, maxWidth: '70%' }}
                    >
                      {s.sub}
                    </div>
                    <button
                      onClick={() => {
                        if (s.action === 'admissions') onOpenCollegeItem?.('入学指南');
                        else if (s.action === 'courses') onViewChange(ViewState.COURSES);
                        else if (s.action === 'live') onViewChange(ViewState.COMMUNITY);
                      }}
                      className="self-start flex items-center font-bold active:scale-95 transition"
                      style={{
                        background: 'rgb(var(--bg-gold-300))',
                        color: 'rgb(var(--fg-navy-900))',
                        fontSize: 12,
                        padding: '8px 14px',
                        /* 实测 34px 高。这里是轮播里唯一的主行动点，
                           药丸直接长到 44 —— 轮播高度由 aspectRatio 定死，
                           内容块是 justify-center，长高只是重新居中，不撑破。 */
                        minHeight: 44,
                        borderRadius: 999,
                        gap: 4,
                      }}
                    >
                      {s.cta}
                      <ChevronRight size={14} strokeWidth={2.6} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </header>

      {/* === StatsBar — below the hero with a slight overlap so the full
           header photo stays visible (was -36, which crowded the hero on
           phones) === */}
      <section className="relative" style={{ paddingLeft: 14, paddingRight: 14, marginTop: -12 }}>
        <div
          style={{
            width: '100%', height: 56,
            borderRadius: 16,
            backgroundColor: 'rgb(var(--bg-white))',
            paddingLeft: 6, paddingRight: 6,
            boxShadow: '0 18px 36px rgb(var(--c-slate-900) / .12), 0 4px 10px rgb(var(--c-slate-900) / .05)',
          }}
        >
          <div className="flex items-center h-full">
            {stats.map((s, i) => {
              const Icon = s.icon;
              return (
                <React.Fragment key={s.label}>
                  <div className="flex items-center justify-center flex-1">
                    <div
                      className="flex items-center justify-center shrink-0"
                      style={{
                        width: 29, height: 29, borderRadius: '50%',
                        backgroundColor: s.tone === 'navy' ? 'rgb(var(--bg-navy-900))' : 'rgb(var(--bg-gold-500))',
                      }}
                    >
                      <Icon
                        size={15}
                        strokeWidth={2}
                        color={s.tone === 'navy' ? 'rgb(var(--fg-gold-300))' : 'rgb(var(--fg-white))'}
                        fill="transparent"
                      />
                    </div>
                    <div style={{ marginLeft: 6 }}>
                      <div
                        style={{
                          fontFamily: '-apple-system, "SF Pro Display", "Helvetica Neue", sans-serif',
                          fontSize: 'clamp(12px, 3.3vw, 13px)', fontWeight: 600, lineHeight: '16px',
                          color: 'rgb(var(--fg-stone-800))', letterSpacing: '-0.2px',
                        }}
                      >
                        {s.value}
                      </div>
                      <div
                        style={{
                          fontFamily: '"PingFang SC", -apple-system, "Helvetica Neue", sans-serif',
                          fontSize: '12px', fontWeight: 500, lineHeight: '14px',
                          color: 'rgb(var(--fg-slate-600))',
                        }}
                      >
                        {s.label}
                      </div>
                    </div>
                  </div>
                  {i < stats.length - 1 && (
                    <div style={{ width: 1, height: 26, backgroundColor: 'rgb(var(--bg-gold-100))', flexShrink: 0 }} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </section>

      {/* 快捷入口 */}
      <section className="px-4" style={{ marginTop: 22 }}>
        <SectionHeader title="快捷入口" action="全部服务" onAction={() => onViewChange(ViewState.COLLEGE_OVERVIEW)} />

        <div
          className="bg-white"
          style={{
            borderRadius: 18,
            boxShadow: '0 6px 20px rgb(var(--c-slate-900) / .05), 0 1px 3px rgb(var(--c-slate-900) / .04)',
            paddingTop: 18, paddingBottom: 18, paddingLeft: 8, paddingRight: 8,
          }}
        >
          <div className="grid grid-cols-4" style={{ gap: 4 }}>
            {quickEntries.map((q) => {
              const Icon = q.icon;
              return (
                <button
                  key={q.title}
                  onClick={() => onViewChange(q.view)}
                  className="flex flex-col items-center text-center active:scale-95 transition-transform"
                  style={{ padding: '4px 4px' }}
                >
                  <div
                    className="flex items-center justify-center"
                    style={{
                      width: 50, height: 50, borderRadius: '50%',
                      backgroundColor: 'rgb(var(--bg-gold-100))',
                      marginBottom: 8,
                    }}
                  >
                    <Icon size={22} strokeWidth={2} color="rgb(var(--fg-gold-500))" />
                  </div>
                  <span
                    style={{
                      fontFamily: '"PingFang SC", -apple-system, sans-serif',
                      fontSize: 13, fontWeight: 700, lineHeight: '18px',
                      color: 'rgb(var(--fg-slate-800))',
                    }}
                  >
                    {q.title}
                  </span>
                  <span
                    style={{
                      fontFamily: '"PingFang SC", -apple-system, sans-serif',
                      fontSize: 12, fontWeight: 400, lineHeight: '14px',
                      color: 'rgb(var(--fg-slate-600))',
                      marginTop: 2,
                    }}
                  >
                    {q.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* === 定制化神学 · 12 项事奉倾向（替代原“免费试听”邀请卡） === */}
      <section className="px-4" style={{ marginTop: 22 }}>
        <SectionHeader title="定制化神学" action="了解更多" onAction={() => onViewChange(ViewState.CUSTOM_THEOLOGY)} />
        <button
          type="button"
          onClick={() => onViewChange(ViewState.CUSTOM_THEOLOGY)}
          className="w-full text-left active:scale-[0.99] transition-transform"
          style={{
            display: 'block', position: 'relative', overflow: 'hidden',
            padding: '16px 16px 15px', borderRadius: 20, color: 'rgb(var(--fg-white))',
            background:
              'radial-gradient(90% 120% at 12% 0%, rgb(var(--bg-gold-300) / .18) 0%, rgb(var(--bg-gold-300) / 0) 42%), linear-gradient(160deg, rgb(var(--bg-navy-950)) 0%, rgb(var(--bg-navy-950)) 100%)',
            border: '1px solid rgb(var(--bd-gold-300) / .28)',
            boxShadow: '0 12px 28px rgb(var(--c-navy-950) / .26), 0 2px 6px rgb(var(--c-navy-950) / .1)',
          }}
        >
          {/* 右侧倾向卡：自动轮播的扇形（每 2.6s 前进一张，展示全部 12 项） */}
          <div aria-hidden style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', width: 152, height: 132, pointerEvents: 'none' }}>
            {[0, 1, 2].map(slot => {
              const a = ARCHETYPES_BASE[(archIdx + slot) % ARCHETYPES_BASE.length];
              return (
                <img
                  key={a.key}
                  src={archImg(a.key)}
                  alt=""
                  loading="lazy"
                  className="animate-fade-in"
                  style={{
                    position: 'absolute', width: 74, borderRadius: 9,
                    left: [0, 39, 78][slot], top: [16, 2, 16][slot],
                    transform: `rotate(${[-10, 0, 10][slot]}deg)`, zIndex: slot === 1 ? 2 : 1,
                    border: '1px solid rgb(var(--bd-gold-300) / .45)', boxShadow: '0 10px 22px rgba(0,0,0,.38)',
                    transition: 'transform .5s ease',
                  }}
                />
              );
            })}
          </div>

          <div style={{ position: 'relative', zIndex: 3, paddingRight: 156, minHeight: 138, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, letterSpacing: '2px', color: 'rgb(var(--fg-gold-300) / .9)' }}>
              AMAS CHRISTIAN PROFILE
            </p>
            <h3
              style={{
                margin: 0, fontSize: 'clamp(15px, 4.4vw, 17.5px)', fontWeight: 900, lineHeight: 1.45, letterSpacing: '0.4px',
                background: 'linear-gradient(180deg, rgb(var(--bg-orange-200)) 10%, rgb(var(--bg-gold-400)) 90%)',
                WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent',
              }}
            >
              认识你的事奉倾向<br />开启专属成长路径
            </h3>
            <p style={{ margin: '7px 0 0', fontSize: '12px', lineHeight: 1.7, color: 'rgb(var(--fg-indigo-50) / .82)', maxWidth: 200 }}>
              看见你的优势组合，匹配适合的课程、服侍与装备方向
            </p>
            <div
              className="inline-flex items-center justify-center"
              style={{
                marginTop: 12, alignSelf: 'flex-start', height: 32, paddingLeft: 16, paddingRight: 12, borderRadius: 16, gap: 4,
                background: 'linear-gradient(180deg, rgb(var(--bg-gold-200)) 0%, rgb(var(--bg-gold-400)) 100%)', color: 'rgb(var(--fg-navy-800))',
                fontSize: 12.5, fontWeight: 800, letterSpacing: '0.3px',
                boxShadow: '0 6px 14px rgb(var(--c-gold-600) / .32), inset 0 1px 0 rgb(var(--c-white) / .55)',
              }}
            >
              测试我的专属定位
              <ChevronRight size={14} strokeWidth={2.6} />
            </div>
          </div>
        </button>
      </section>

      {/* 精选免费公开课 */}
      <section className="px-4" style={{ marginTop: 22 }}>
        <SectionHeader title="精选免费公开课" action="查看全部" onAction={() => onViewChange(ViewState.COURSES)} />
        <div className="grid grid-cols-2 gap-2.5">
          {featured.map((c) => (
            /* 原本是带 onClick 的 <div> —— 键盘和读屏都够不到它。改成 button。 */
            <button
              key={c.id}
              type="button"
              onClick={() => (c.real && onCourseClick ? onCourseClick(c.id) : onViewChange(ViewState.COURSES))}
              className="relative w-full text-left rounded-2xl overflow-hidden h-36 cursor-pointer shadow-sm active:scale-[0.98] transition-transform"
            >
              <img src={c.cover} alt={c.title} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-navy-950/90 via-navy-950/30 to-transparent"></div>
              <span className="absolute top-2 left-2 bg-amber-400/90 text-navy-950 text-[12px] font-extrabold px-1.5 py-0.5 rounded-full tracking-wide">
                {c.badge}
              </span>
              <div className="absolute bottom-0 left-0 right-0 p-3 text-white">
                <p className="text-[15px] font-extrabold leading-tight">{c.title}</p>
                <p className="text-[12px] text-white/80 mt-0.5">{c.instructor}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 最新公告 */}
      <section className="px-4" style={{ marginTop: 22 }}>
        <SectionHeader title="最新公告" action="查看全部" onAction={() => onViewChange(ViewState.ALL_ANNOUNCEMENTS)} />
        <div
          className="bg-white"
          style={{
            borderRadius: 18,
            boxShadow: '0 6px 20px rgb(var(--c-slate-900) / .05), 0 1px 3px rgb(var(--c-slate-900) / .04)',
            paddingTop: 6, paddingBottom: 6, paddingLeft: 18, paddingRight: 18,
          }}
        >
          {/* 这三条不是刚从服务器取到的时候，必须当场说出来。
              首页是大多数人唯一会看的一屏；把源码里写死的示例公告
              摆在这里当学院通知，读的人没有任何办法分辨。
              措辞与公告页共用 services/newsFeed.ts，两边不许各写一份。 */}
          {newsNotice && (
            <div
              data-testid="dashboard-news-source"
              role="status"
              style={{
                marginTop: 8, marginBottom: 2, padding: '8px 10px', borderRadius: 12,
                backgroundColor: newsNotice.tone === 'warn' ? 'rgb(var(--bg-amber-50))' : 'rgb(var(--bg-slate-50))',
                border: `1px solid ${newsNotice.tone === 'warn' ? 'rgb(var(--bd-amber-200))' : 'rgb(var(--bd-slate-200))'}`,
                color: newsNotice.tone === 'warn' ? 'rgb(var(--fg-amber-800))' : 'rgb(var(--fg-slate-600))',
                fontFamily: '"PingFang SC", -apple-system, sans-serif',
                fontSize: 12, lineHeight: '17px',
              }}
            >
              <p style={{ margin: 0 }}>{newsNotice.text}</p>
              {onReloadNews && newsNotice.canRetry && (
                <button
                  type="button"
                  onClick={onReloadNews}
                  /* 44×44 是本仓既有的触控下限（verify-touch-targets 在管）。
                     视觉上仍是一颗小药丸：撑高靠上下 padding，多出来的高度
                     用等量负 margin 收回，行距一点不变 —— 与 SectionHeader
                     里那六个文字入口同一手法。 */
                  style={{
                    marginTop: -4, minHeight: 44, minWidth: 44,
                    paddingTop: 12, paddingBottom: 12, paddingLeft: 14, paddingRight: 14,
                    marginBottom: -6,
                    display: 'inline-flex', alignItems: 'center',
                    borderRadius: 999,
                    backgroundColor: 'rgb(var(--bg-amber-700))', color: 'rgb(var(--fg-white))',
                    fontSize: 12, fontWeight: 700,
                  }}
                >
                  重新加载公告
                </button>
              )}
            </div>
          )}

          {/* Rows */}
          <div>
            {newsItems.slice(0, 3).map((news) => (
              /* 原本是带 onClick 的 <div>：鼠标能点，键盘 Tab 不过去、读屏念不到、
                 回车也没反应。同一个文件里的精选课程卡早就因为这个改成了 button，
                 公告行漏了。aria-label 带上标题 —— 读屏用户听到的不能只是「按钮」。 */
              <button
                key={news.id}
                type="button"
                onClick={() => onViewChange(ViewState.ALL_ANNOUNCEMENTS)}
                aria-label={`公告：${news.title}`}
                className="w-full text-left flex items-center justify-between cursor-pointer"
                /* 8px 上下 padding 时整行只有 36 高 —— 变成真控件之后
                   verify-touch-targets 立刻抓到它低于本仓 44×44 的下限。
                   这里不用 SectionHeader 那种负 margin 收高的写法：三行是竖着挨着的，
                   负 margin 会让相邻两行的热区互相压住，反而说不清点到了谁。
                   直接给到 44，卡片高 24px —— 这是为达标付的实际代价。 */
                style={{ paddingTop: 12, paddingBottom: 12, minHeight: 44 }}
              >
                <div className="flex items-center min-w-0 flex-1 pr-3" style={{ gap: 10 }}>
                  <span
                    style={{
                      width: 6, height: 6, borderRadius: '50%',
                      backgroundColor: 'rgb(var(--bg-blue-500))',
                      flexShrink: 0,
                    }}
                  />
                  <p
                    style={{
                      fontFamily: '"PingFang SC", -apple-system, sans-serif',
                      fontSize: 14, fontWeight: 400, lineHeight: '20px',
                      color: 'rgb(var(--fg-slate-700))', margin: 0,
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                    }}
                  >
                    {news.title}
                  </p>
                </div>
                <span
                  style={{
                    fontFamily: '-apple-system, "SF Pro Text", "Helvetica Neue", sans-serif',
                    fontSize: 12, fontWeight: 500,
                    color: 'rgb(var(--fg-gold-700))',
                    fontVariantNumeric: 'tabular-nums',
                    flexShrink: 0,
                  }}
                >
                  {news.date}
                </span>
              </button>
            ))}
            {newsItems.length === 0 && (
              <p
                style={{
                  fontFamily: '"PingFang SC", sans-serif',
                  fontSize: 12, color: 'rgb(var(--fg-slate-600))',
                  textAlign: 'center', padding: '12px 0', fontStyle: 'italic',
                }}
              >
                {emptyFeedText(newsStatus)}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 课程路径 */}
      <section className="px-4" style={{ marginTop: 22 }}>
        <SectionHeader title="课程路径" action="了解更多" onAction={() => onOpenCoursePath ? onOpenCoursePath() : onViewChange(ViewState.COURSE_PATH)} />
        <div className="grid grid-cols-4" style={{ gap: 8 }}>
          {coursePaths.map((p) => (
            <button
              key={p.level}
              onClick={() => onOpenCoursePath ? onOpenCoursePath(p.tier) : onViewChange(ViewState.COURSES)}
              className="bg-white flex flex-col items-center text-center active:scale-[0.97] transition-transform"
              style={{
                borderRadius: 14,
                paddingTop: 12, paddingBottom: 12, paddingLeft: 6, paddingRight: 6,
                boxShadow: '0 2px 8px rgb(var(--c-slate-900) / .04)',
                border: '1px solid rgb(var(--bd-stone-100))',
              }}
            >
              <div
                className="flex items-center justify-center"
                style={{
                  width: 36, height: 36, borderRadius: '50%',
                  backgroundColor: p.tint, marginBottom: 6,
                }}
              >
                <GraduationCap size={18} strokeWidth={2} color={p.tone} />
              </div>
              <span
                style={{
                  fontFamily: '"PingFang SC", -apple-system, sans-serif',
                  fontSize: 12, fontWeight: 700, color: 'rgb(var(--fg-slate-800))', lineHeight: '16px',
                }}
              >
                {p.level}
              </span>
              <span
                style={{
                  fontFamily: '"PingFang SC", -apple-system, sans-serif',
                  fontSize: 12, fontWeight: 400, color: 'rgb(var(--fg-slate-600))',
                  lineHeight: '12px', marginTop: 2,
                }}
              >
                {p.cn}
              </span>
            </button>
          ))}
        </div>
      </section>

      {libraryPicks.length > 0 && <section className="px-4" style={{ marginTop: 22 }}>
        <SectionHeader title="图书馆精选" action="进入图书馆" onAction={() => onViewChange(ViewState.LIBRARY)} />
        <div
          className="bg-white"
          style={{
            borderRadius: 18,
            boxShadow: '0 6px 20px rgb(var(--c-slate-900) / .05), 0 1px 3px rgb(var(--c-slate-900) / .04)',
            paddingTop: 6, paddingBottom: 6, paddingLeft: 14, paddingRight: 14,
          }}
        >
          {libraryPicks.map((item, idx) => (
            <button
              key={item.title}
              onClick={() => onViewChange(ViewState.LIBRARY)}
              className="w-full flex items-center text-left"
              style={{
                paddingTop: 12, paddingBottom: 12, gap: 12,
                borderTop: idx > 0 ? '1px solid rgb(var(--bd-gold-100))' : 'none',
              }}
            >
              <div
                className="flex items-center justify-center shrink-0"
                style={{
                  width: 38, height: 38, borderRadius: 10,
                  backgroundColor: 'rgb(var(--bg-gold-100))',
                }}
              >
                <BookOpen size={18} strokeWidth={2} color="rgb(var(--fg-gold-500))" />
              </div>
              <div className="flex-1 min-w-0">
                <p
                  style={{
                    fontFamily: '"PingFang SC", -apple-system, sans-serif',
                    fontSize: 14, fontWeight: 600, lineHeight: '20px',
                    color: 'rgb(var(--fg-slate-800))', margin: 0,
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}
                >
                  {item.title}
                </p>
                <p
                  style={{
                    fontFamily: '"PingFang SC", -apple-system, sans-serif',
                    fontSize: 12, fontWeight: 400, lineHeight: '16px',
                    color: 'rgb(var(--fg-slate-600))', margin: 0, marginTop: 2,
                  }}
                >
                  {item.sub}
                </p>
              </div>
              <span
                style={{
                  fontFamily: '"PingFang SC", -apple-system, sans-serif',
                  fontSize: 12, fontWeight: 600, color: 'rgb(var(--fg-gold-700))',
                  backgroundColor: 'rgb(var(--bg-gold-100))',
                  paddingLeft: 8, paddingRight: 8, paddingTop: 3, paddingBottom: 3,
                  borderRadius: 6, flexShrink: 0,
                }}
              >
                {item.tag}
              </span>
              <ChevronRight size={14} color="rgb(var(--fg-stone-300))" strokeWidth={2} />
            </button>
          ))}
        </div>
      </section>}

      {/* === 客服咨询浮标 — fixed bottom-right, opens the chat view === */}
      <div
        className="fixed left-0 right-0 max-w-md mx-auto z-[60] pointer-events-none"
        style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 92px)' }}
      >
        <button
          onClick={() => setShowAIChat(true)}
          aria-label="客服咨询"
          className="pointer-events-auto absolute flex flex-col items-center justify-center active:scale-90 transition-transform"
          style={{
            right: 16, bottom: 0,
            width: 54, height: 54, borderRadius: '50%',
            background: 'linear-gradient(160deg, rgb(var(--bg-navy-700)) 0%, rgb(var(--bg-navy-900)) 70%)',
            border: '1.5px solid rgb(var(--bd-gold-300) / .55)',
            boxShadow: '0 8px 20px rgb(var(--c-navy-900) / .35), 0 2px 6px rgb(var(--c-slate-900) / .15)',
          }}
        >
          <Headset size={22} strokeWidth={2} color="rgb(var(--fg-gold-300))" />
          <span
            style={{
              fontFamily: '"PingFang SC", -apple-system, sans-serif',
              fontSize: 12, fontWeight: 700, color: 'rgb(var(--fg-gold-300))',
              lineHeight: '10px', marginTop: 2, letterSpacing: '0.5px',
            }}
          >
            咨询
          </span>
        </button>
      </div>

      {showSearch && (
        <React.Suspense fallback={null}>
          <GlobalSearch
            courses={courses}
            newsItems={newsItems}
            newsStatus={newsStatus}
            catalog={catalog}
            onClose={() => setShowSearch(false)}
            onCourseClick={(id) => onCourseClick?.(id)}
            onViewChange={onViewChange}
            onOpenCollegeItem={(item) => onOpenCollegeItem?.(item)}
          />
        </React.Suspense>
      )}

      {showAIChat && (
        <React.Suspense fallback={null}>
          <AIServiceChat onClose={() => setShowAIChat(false)} />
        </React.Suspense>
      )}
    </div>
  );
};

export default Dashboard;
