import { ReactNode } from 'react';
import { tabs } from '../../data/mockData';
import { TabKey } from '../../types/app';

// Inline SVG icons (Lucide-inspired): home, book-open, users, library, user.
// Kept dependency-free — each icon is <200 bytes gzipped.

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="m3 11 9-7 9 7v9a2 2 0 0 1-2 2h-4v-6H9v6H5a2 2 0 0 1-2-2v-9Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BookOpenIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M2 5a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2V5Zm20 0a1 1 0 0 0-1-1h-5a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7V5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UsersIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 21a7 7 0 0 1 14 0M15 14a6 6 0 0 1 7 7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LibraryIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M4 4v16M8 4v16M13 5l2-1 5 14-2 1L13 5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const icons: Record<TabKey, ReactNode> = {
  home: <HomeIcon />,
  courses: <BookOpenIcon />,
  community: <UsersIcon />,
  library: <LibraryIcon />,
  profile: <UserIcon />,
};

export function BottomNav({
  activeTab,
  onChange,
  badgeCounts = {},
}: {
  activeTab: TabKey;
  onChange: (tab: TabKey) => void;
  badgeCounts?: Partial<Record<TabKey, number>>;
}) {
  return (
    <nav className="bottom-nav bottom-nav-v2">
      {tabs.map((tab) => {
        const isActive = tab.key === activeTab;
        const badge = badgeCounts[tab.key];
        return (
          <button
            key={tab.key}
            type="button"
            className={isActive ? 'nav-btn bottom-nav-v2-btn active' : 'nav-btn bottom-nav-v2-btn'}
            onClick={() => onChange(tab.key)}
          >
            <span className="bottom-nav-v2-icon" aria-hidden="true">
              {icons[tab.key]}
              {badge ? (
                <span className="nav-badge bottom-nav-v2-badge">
                  {badge > 99 ? '99+' : badge}
                </span>
              ) : null}
            </span>
            <span className="bottom-nav-v2-label">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
