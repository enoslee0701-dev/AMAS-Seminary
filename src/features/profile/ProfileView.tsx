import { useMemo } from 'react';
import type { SetStateAction } from 'react';
import { DisplayCourse } from '../courses/courseState';
import { LibraryRuntimeRecord, ProfileState } from '../../types/app';

// AppShell (src/App.tsx) still hands us the full dashboard prop set from the
// original ProfileView — workspace probes, pending replay queues, backup
// helpers, reminder funnels, etc. The rewritten Profile tab only consumes a
// tiny slice. Extras are accepted with an index signature so AppShell keeps
// compiling unchanged; `onUpdateProfile` / `onOpenResource` are narrowed for
// future use.
type ProfileViewRequiredProps = {
  profile: ProfileState;
  displayCourses: DisplayCourse[];
  libraryRuntimeRecord: LibraryRuntimeRecord;
  onLogout: () => void;
  onOpenCourse?: (courseId: string) => void;
};
type LegacyProfileProps = Record<string, unknown> & {
  onUpdateProfile?: (value: SetStateAction<ProfileState>) => Promise<void>;
  onOpenResource?: (resourceId: string) => void;
};

// ---------------------------------------------------------------------------
// Icons — inline SVGs, Lucide-inspired stroke style to match other v2 views.
// ---------------------------------------------------------------------------

// Shared stroke attributes — keeps icon JSX short and uniform.
const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const GearIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <circle cx="12" cy="12" r="3" {...STROKE} strokeWidth="1.8" />
    <path
      d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1A2 2 0 1 1 4.3 17l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"
      {...STROKE}
      strokeWidth="1.6"
    />
  </svg>
);

const PencilIcon = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
    <path d="m4 20 4-1 11-11a2.2 2.2 0 0 0-3-3L5 16l-1 4Z" {...STROKE} strokeWidth="1.8" />
  </svg>
);

const BookIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <path
      d="M4 5.5A1.5 1.5 0 0 1 5.5 4H19v14H5.5A1.5 1.5 0 0 1 4 16.5V5.5Zm0 11A1.5 1.5 0 0 1 5.5 15H19v4H5.5A1.5 1.5 0 0 1 4 17.5"
      {...STROKE}
      strokeWidth="1.6"
    />
  </svg>
);

const ClockIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <circle cx="12" cy="12" r="9" {...STROKE} strokeWidth="1.6" />
    <path d="M12 7v5l3.5 2" {...STROKE} strokeWidth="1.8" />
  </svg>
);

const ZapIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <path d="M13 3 4 14h7l-1 7 9-11h-7l1-7Z" {...STROKE} strokeWidth="1.6" />
  </svg>
);

const DocumentSealIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d="M7 3h7l5 5v13H7Z" {...STROKE} strokeWidth="1.6" />
    <path d="M14 3v5h5" {...STROKE} strokeWidth="1.6" />
    <circle cx="13" cy="15" r="2.2" {...STROKE} strokeWidth="1.6" />
    <path d="M13 17.2V20l-1.4-.9-1.4.9v-2.8" {...STROKE} strokeWidth="1.6" />
  </svg>
);

const ChevronRightIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="m9 6 6 6-6 6" {...STROKE} strokeWidth="2" />
  </svg>
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Badge shown next to the username. `profile.role` is something like
// "神学学士 B.Th 学员" — we pluck the degree token out. If no match we fall
// back to an em-dash so the pill still has a readable label.
const DEGREE_PATTERN = /\b(B\.Th|M\.Div|M\.P\.Th|D\.Min|Ph\.D\.)\b/;
function extractDegree(role: string): string {
  const match = role.match(DEGREE_PATTERN);
  return match ? match[1] : '—';
}

// Short day labels (Mon..Sun) for the weekly chart x-axis.
const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;

// Build the last-seven-day activity buckets (Mon..Sun, left-to-right) from
// course runtime `lastStudiedAt` timestamps. Empty data is fine — buckets
// stay at 0 and the chart degrades to minimum-height tracks via the SVG.
function buildWeeklyActivity(displayCourses: DisplayCourse[]): { counts: number[]; todayIndex: number } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayWeekdayMon = (today.getDay() + 6) % 7; // 0 = Mon, 6 = Sun
  const counts = new Array<number>(7).fill(0);
  for (const course of displayCourses) {
    const iso = course.runtime.lastStudiedAt;
    if (!iso) continue;
    const when = new Date(iso);
    if (Number.isNaN(when.getTime())) continue;
    const day = new Date(when.getFullYear(), when.getMonth(), when.getDate());
    const diffDays = Math.round((today.getTime() - day.getTime()) / 86_400_000);
    if (diffDays < 0 || diffDays > 6) continue;
    const weekdayIndex = (todayWeekdayMon - diffDays + 7) % 7;
    // Without per-day granularity we attribute the full course completion
    // count to its most recent study day — a rough but non-empty signal.
    counts[weekdayIndex] += Math.max(1, course.completedLessonsCount);
  }
  return { counts, todayIndex: todayWeekdayMon };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ProfileView(props: ProfileViewRequiredProps & LegacyProfileProps) {
  const { profile, displayCourses, libraryRuntimeRecord, onLogout } = props;

  // Course stat roll-ups. `progressValue` is rounded from completedLessonIds
  // ÷ syllabus.length, so >=100 means fully completed and >0/<100 means in
  // progress. `completedLessonsCount` is the raw lesson tally.
  const { completedCourseCount, inProgressCourseCount, totalCompletedLessons } = useMemo(() => {
    let done = 0;
    let active = 0;
    let lessons = 0;
    for (const course of displayCourses) {
      if (course.progressValue >= 100) done += 1;
      else if (course.progressValue > 0) active += 1;
      lessons += course.completedLessonsCount;
    }
    return { completedCourseCount: done, inProgressCourseCount: active, totalCompletedLessons: lessons };
  }, [displayCourses]);

  // 学习时长 — expressed as estimated hours at 0.75h per lesson (roughly one
  // class-period per syllabus item). Integer hours show plain, fractional
  // hours show one decimal; empty runtime always reads "0 小时".
  const studyHoursLabel = useMemo(() => {
    const hours = totalCompletedLessons * 0.75;
    if (hours === 0) return '0 小时';
    const rounded = Math.round(hours * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)} 小时`;
  }, [totalCompletedLessons]);

  // Library counts from the runtime record — favorites drive the 收藏 badge,
  // viewed drives the transcript card's 资料已读 badge.
  const { favoriteCount, viewedCount } = useMemo(() => {
    let fav = 0;
    let seen = 0;
    for (const item of Object.values(libraryRuntimeRecord)) {
      if (item.favorite) fav += 1;
      if (item.viewed) seen += 1;
    }
    return { favoriteCount: fav, viewedCount: seen };
  }, [libraryRuntimeRecord]);

  // Three most recently studied courses for the "最近学习" list.
  const recentCourses = useMemo(
    () =>
      [...displayCourses]
        .filter((course) => course.runtime.lastStudiedAt)
        .sort((l, r) => {
          const lt = l.runtime.lastStudiedAt ? new Date(l.runtime.lastStudiedAt).getTime() : 0;
          const rt = r.runtime.lastStudiedAt ? new Date(r.runtime.lastStudiedAt).getTime() : 0;
          return rt - lt;
        })
        .slice(0, 3),
    [displayCourses],
  );

  // Weekly chart data + today highlight.
  const { counts: weeklyCounts, todayIndex: todayWeekday } = useMemo(
    () => buildWeeklyActivity(displayCourses),
    [displayCourses],
  );
  const weeklyPeak = Math.max(1, ...weeklyCounts);

  // --- Level ring -------------------------------------------------------
  // The centre number on the ring is the user's rough "level" — we use the
  // total lessons completed with a floor of 1 so the badge never looks empty.
  // Progress around the ring is a scaled fraction of lessons out of a soft
  // cap (20 lessons = one full loop) to give growing users visible motion.
  const ringLevel = Math.max(1, totalCompletedLessons);
  const ringFraction = Math.min(1, totalCompletedLessons / 20);
  const RING_RADIUS = 36;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const ringDashOffset = RING_CIRCUMFERENCE * (1 - ringFraction);

  // --- Handlers ----------------------------------------------------------
  const handleOpenSettings = () => {
    console.info('[AMAS] profile settings placeholder invoked');
    if (typeof window !== 'undefined') {
      window.alert('设置页即将上线');
    }
  };

  const handleOpenTranscript = () => {
    console.info('[AMAS] 成绩单即将上线');
    if (typeof window !== 'undefined') {
      window.alert('成绩单即将上线');
    }
  };

  const handleEditAvatar = () => {
    console.info('[AMAS] profile avatar edit placeholder invoked');
  };

  const handleOpenCourse = (courseId: string) => {
    if (props.onOpenCourse) {
      props.onOpenCourse(courseId);
    }
  };

  // --- Derived display values -------------------------------------------
  const username = profile.name?.trim() ? profile.name : '—';
  const email = profile.email?.trim() ? profile.email : '—';
  const degreeBadge = extractDegree(profile.role ?? '');

  return (
    <section className="profile-v2-page">
      <div className="profile-v2-chrome">
        <button
          type="button"
          className="profile-v2-settings-btn"
          aria-label="打开设置"
          onClick={handleOpenSettings}
        >
          <GearIcon />
        </button>
      </div>

      <section className="profile-v2-hero">
        <div className="profile-v2-ring" aria-hidden="true">
          <svg viewBox="0 0 80 80" width="80" height="80">
            <defs>
              <linearGradient id="profile-v2-ring-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#22d3ee" />
                <stop offset="100%" stopColor="#14b8a6" />
              </linearGradient>
            </defs>
            <circle cx="40" cy="40" r={RING_RADIUS} fill="none" stroke="rgba(148,163,184,0.28)" strokeWidth="5" />
            <circle
              cx="40"
              cy="40"
              r={RING_RADIUS}
              fill="none"
              stroke="url(#profile-v2-ring-gradient)"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={ringDashOffset}
              transform="rotate(-90 40 40)"
            />
          </svg>
          <span className="profile-v2-ring-value">{ringLevel}</span>
          <button
            type="button"
            className="profile-v2-ring-edit"
            aria-label="编辑头像"
            onClick={handleEditAvatar}
          >
            <PencilIcon />
          </button>
        </div>
        <div className="profile-v2-identity">
          <div className="profile-v2-identity-top">
            <strong className="profile-v2-username">{username}</strong>
            <span className="profile-v2-degree-badge">{degreeBadge}</span>
          </div>
          <span className="profile-v2-email">{email}</span>
        </div>
      </section>

      <div className="profile-v2-stat-row">
        {[
          { icon: <BookIcon />, cls: 'book', value: completedCourseCount, label: '已修课程' },
          { icon: <ClockIcon />, cls: 'clock', value: studyHoursLabel, label: '学习时长' },
          { icon: <ZapIcon />, cls: 'zap', value: inProgressCourseCount, label: '进行中课程' },
        ].map((stat) => (
          <article key={stat.label} className="profile-v2-stat-card">
            <span className={`profile-v2-stat-icon profile-v2-stat-icon--${stat.cls}`} aria-hidden="true">
              {stat.icon}
            </span>
            <strong className="profile-v2-stat-value">{stat.value}</strong>
            <span className="profile-v2-stat-label">{stat.label}</span>
          </article>
        ))}
      </div>

      <section className="profile-v2-activity-card">
        <header className="profile-v2-activity-title">
          <span className="profile-v2-activity-dot" aria-hidden="true" />
          <strong>学习动态</strong>
        </header>
        <div className="profile-v2-chart" role="img" aria-label="过去 7 天学习动态">
          <svg viewBox="0 0 280 120" width="100%" height="120" preserveAspectRatio="none">
            {weeklyCounts.map((count, index) => {
              const barWidth = 22;
              const gap = (280 - barWidth * 7) / 6;
              const barHeight = Math.max(2, (count / weeklyPeak) * 100);
              return (
                <rect
                  key={WEEKDAY_LABELS[index]}
                  className={`profile-v2-chart-bar${index === todayWeekday ? ' profile-v2-chart-bar--today' : ''}`}
                  x={index * (barWidth + gap)}
                  y={110 - barHeight}
                  width={barWidth}
                  height={barHeight}
                  rx={4}
                />
              );
            })}
          </svg>
          <div className="profile-v2-chart-labels" aria-hidden="true">
            {WEEKDAY_LABELS.map((label, index) => (
              <span
                key={label}
                className={`profile-v2-chart-label${index === todayWeekday ? ' profile-v2-chart-label--today' : ''}`}
              >
                {label}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="profile-v2-recent-card">
        <header className="profile-v2-recent-head">
          <strong className="profile-v2-recent-title">最近学习</strong>
          <span className="profile-v2-recent-meta">收藏 {favoriteCount} 门</span>
        </header>
        {recentCourses.length === 0 ? (
          <div className="profile-v2-recent-empty">
            <strong>还没有最近学习记录</strong>
            <span>开始一门课程后，这里会显示你的最近进度。</span>
          </div>
        ) : (
          <ul className="profile-v2-recent-list">
            {recentCourses.map((course) => {
              const pct = Math.min(100, Math.max(0, course.progressValue));
              return (
                <li key={course.id}>
                  <button type="button" className="profile-v2-recent-item" onClick={() => handleOpenCourse(course.id)}>
                    <span className={`profile-v2-recent-cover profile-v2-recent-cover--${course.coverTone}`} aria-hidden="true">
                      {course.title.slice(0, 1)}
                    </span>
                    <span className="profile-v2-recent-copy">
                      <strong>{course.title}</strong>
                      <span className="profile-v2-recent-progress">
                        <span className="profile-v2-recent-progress-fill" style={{ width: `${pct}%` }} />
                      </span>
                      <span className="profile-v2-recent-progress-label">{pct}%</span>
                    </span>
                    <span className="profile-v2-recent-chevron" aria-hidden="true">
                      <ChevronRightIcon />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <button
        type="button"
        className="profile-v2-transcript-card"
        onClick={handleOpenTranscript}
      >
        <span className="profile-v2-transcript-icon" aria-hidden="true">
          <DocumentSealIcon />
        </span>
        <span className="profile-v2-transcript-copy">
          <strong>我的成绩单</strong>
          <span>查看每门课的课堂评估与导师反馈</span>
        </span>
        <span className="profile-v2-transcript-badge">资料已读 {viewedCount}</span>
        <span className="profile-v2-transcript-chevron" aria-hidden="true">
          <ChevronRightIcon />
        </span>
      </button>

      <button
        type="button"
        className="profile-v2-signout"
        onClick={onLogout}
      >
        退出登录
      </button>
    </section>
  );
}
