import { useState } from 'react';
import type { TabKey } from '../../types/app';
import {
  homeAnnouncementDetails,
  homeAnnouncements,
  homeQuickEntries,
  homeVisionPoints,
} from '../../data/mockData';

type HomeViewProps = {
  // Navigation actions — the only callbacks the rewritten Home needs. Extras
  // on the AppShell callsite (profileName, displayCourses, …) are accepted
  // for back-compat but not consumed; marked optional via intersection below.
  onOpenCourse: (courseId: string) => void;
  onOpenResource: (resourceId: string) => void;
  onOpenProfile: () => void;
  onOpenCommunityInbox: (options?: {
    section?: 'conversations' | 'notifications';
    conversationId?: string;
    notificationId?: string;
  }) => void;
  onSwitchTab?: (tab: TabKey) => void;
};

// Allow AppShell to keep passing its existing prop bag — extra props are
// ignored but still type-check.
type LegacyExtras = {
  profileName?: unknown;
  storageScopeKey?: unknown;
  displayCourses?: unknown;
  continueLearningCourses?: unknown;
  learningOverview?: unknown;
  recentViewedResources?: unknown;
  libraryRuntimeRecord?: unknown;
  conversations?: unknown;
  notifications?: unknown;
};

const toneDotClass: Record<'alert' | 'info' | 'calm', string> = {
  alert: 'home-v2-dot--alert',
  info: 'home-v2-dot--info',
  calm: 'home-v2-dot--calm',
};

function formatAnnouncementDate(iso: string): string {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return iso;
  const [, , month, day] = match;
  return `${Number(month)}月${Number(day)}日`;
}

// Icons — inline SVG so we don't add a dependency. Source inspiration: Lucide
// iconset (bell, book-open, arrow-right, graduation-cap, monitor-play, leaf).

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M15 17h5l-1.4-1.4a2 2 0 0 1-.6-1.4V11a6 6 0 0 0-4-5.7V5a2 2 0 1 0-4 0v.3A6 6 0 0 0 6 11v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0m6 0H9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="m9 6 6 6-6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GraduationCapIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M22 10 12 5 2 10l10 5 10-5Zm-4 2v5c0 1.7-2.7 3-6 3s-6-1.3-6-3v-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MonitorPlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <rect x="2" y="4" width="20" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M10 9v4l4-2-4-2Z" fill="currentColor" stroke="currentColor" strokeWidth="0.5" />
      <path d="M8 22h8M12 18v4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function LeafCrossIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M12 3v18M7 8h10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M17 13c0 3-2 5-5 5s-5-2-5-5c2 0 4 .5 5 2 1-1.5 3-2 5-2Z"
        fill="currentColor"
        opacity="0.25"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HomeView(props: HomeViewProps & LegacyExtras) {
  const { onOpenCourse, onOpenResource, onOpenProfile, onOpenCommunityInbox, onSwitchTab } = props;
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);

  const openQuickEntry = (entryId: string) => {
    if (entryId === 'academy') {
      // Academy overview lives on the Profile tab's学院概览 section today.
      onOpenProfile();
      return;
    }
    if (entryId === 'digital') {
      // Digital education maps to the Courses tab (online lectures & remote resources).
      if (onSwitchTab) {
        onSwitchTab('courses');
      } else {
        onOpenProfile();
      }
    }
  };

  const openAnnouncementDetail = (
    actionTarget: string,
    courseId?: string,
    resourceId?: string,
  ) => {
    if (actionTarget === 'course' && courseId) {
      onOpenCourse(courseId);
      return;
    }
    if (actionTarget === 'resource' && resourceId) {
      onOpenResource(resourceId);
      return;
    }
    if (actionTarget === 'conversations') {
      onOpenCommunityInbox({ section: 'conversations' });
      return;
    }
    onOpenCommunityInbox({ section: 'notifications' });
  };

  const academyEntry = homeQuickEntries.find((entry) => entry.badge === 'Academy') ?? null;
  const digitalEntry = homeQuickEntries.find((entry) => entry.badge === 'Digital') ?? null;

  return (
    <>
      <section className="home-v2-hero">
        <div className="home-v2-hero-top">
          <div className="home-v2-logo" aria-hidden="true">AMAS</div>
        </div>
        <div className="home-v2-hero-copy">
          <h1 className="home-v2-hero-title">亚洲宣教神学院</h1>
          <p className="home-v2-hero-subtitle">ASIA MISSIONARY ASSOCIATION SEMINARY</p>
        </div>
        <article className="home-v2-verse">
          <p className="home-v2-verse-line">&ldquo;我可以差遣谁呢？谁肯为我们去呢？&rdquo;</p>
          <p className="home-v2-verse-line">&ldquo;主啊，我在这里，请差遣我！&rdquo;</p>
          <p className="home-v2-verse-ref">（赛6:8）</p>
        </article>
      </section>

      <section className="home-v2-card home-v2-card--announcements">
        <header className="home-v2-card-head">
          <div className="home-v2-card-title">
            <span className="home-v2-card-icon home-v2-card-icon--bell" aria-hidden="true">
              <BellIcon />
            </span>
            <strong>最新公告</strong>
          </div>
          <button
            type="button"
            className="home-v2-card-link"
            onClick={() => setAnnouncementsOpen(true)}
          >
            查看全部
            <ChevronRightIcon />
          </button>
        </header>
        <ul className="home-v2-announcement-list">
          {homeAnnouncements.map((item) => (
            <li key={item.id} className="home-v2-announcement-row">
              <span className={`home-v2-dot ${toneDotClass[item.tone]}`} aria-hidden="true" />
              <span className="home-v2-announcement-title">{item.title}</span>
              <span className="home-v2-announcement-date">{formatAnnouncementDate(item.date)}</span>
            </li>
          ))}
        </ul>
      </section>

      {academyEntry && (
        <button
          type="button"
          className="home-v2-entry"
          onClick={() => openQuickEntry(academyEntry.id)}
        >
          <span className="home-v2-entry-icon home-v2-entry-icon--academy" aria-hidden="true">
            <GraduationCapIcon />
          </span>
          <span className="home-v2-entry-copy">
            <strong>{academyEntry.title}</strong>
            <span>{academyEntry.detail}</span>
          </span>
          <span className="home-v2-entry-chevron" aria-hidden="true">
            <ChevronRightIcon />
          </span>
        </button>
      )}

      {digitalEntry && (
        <button
          type="button"
          className="home-v2-entry"
          onClick={() => openQuickEntry(digitalEntry.id)}
        >
          <span className="home-v2-entry-icon home-v2-entry-icon--digital" aria-hidden="true">
            <MonitorPlayIcon />
          </span>
          <span className="home-v2-entry-copy">
            <strong>{digitalEntry.title}</strong>
            <span>{digitalEntry.detail}</span>
          </span>
          <span className="home-v2-entry-chevron" aria-hidden="true">
            <ChevronRightIcon />
          </span>
        </button>
      )}

      <section className="home-v2-card home-v2-card--vision">
        <header className="home-v2-card-head">
          <div className="home-v2-card-title">
            <span className="home-v2-card-icon home-v2-card-icon--vision" aria-hidden="true">
              <LeafCrossIcon />
            </span>
            <strong>三大异象</strong>
          </div>
        </header>
        <ol className="home-v2-vision-list">
          {homeVisionPoints.map((text, index) => (
            <li key={text} className="home-v2-vision-item">
              <span className="home-v2-vision-index" aria-hidden="true">{index + 1}</span>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>

      {announcementsOpen && (
        <div
          className="home-v2-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="最新公告详情"
          onClick={() => setAnnouncementsOpen(false)}
        >
          <div
            className="home-v2-sheet"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="home-v2-sheet-head">
              <div>
                <p className="eyebrow">Notice Center</p>
                <strong>最新公告</strong>
              </div>
              <button
                type="button"
                className="home-v2-sheet-close"
                aria-label="关闭公告详情"
                onClick={() => setAnnouncementsOpen(false)}
              >
                ×
              </button>
            </header>
            <ul className="home-v2-sheet-list">
              {homeAnnouncementDetails.map((item) => (
                <li key={item.id} className="home-v2-sheet-item">
                  <p className="home-v2-sheet-eyebrow">{item.eyebrow}</p>
                  <strong>{item.title}</strong>
                  <p className="home-v2-sheet-detail">{item.detail}</p>
                  <button
                    type="button"
                    className="home-v2-sheet-action"
                    onClick={() => {
                      setAnnouncementsOpen(false);
                      openAnnouncementDetail(item.actionTarget, item.courseId, item.resourceId);
                    }}
                  >
                    {item.actionLabel}
                    <ChevronRightIcon />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
