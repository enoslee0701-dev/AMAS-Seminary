import { TabKey } from '../../types/app';

const descriptions: Record<TabKey, { eyebrow: string; title: string; chip: string }> = {
  home: {
    eyebrow: 'Product Source',
    title: '源码产品主线',
    chip: 'Primary',
  },
  courses: {
    eyebrow: 'Courses Rebuild',
    title: '课程模块重建',
    chip: 'Phase 2',
  },
  community: {
    eyebrow: 'Community Sandbox',
    title: '校友圈次级恢复区',
    chip: 'Secondary',
  },
  library: {
    eyebrow: 'Library Rebuild',
    title: '图书馆模块',
    chip: 'Phase 4',
  },
  profile: {
    eyebrow: 'Profile Rebuild',
    title: '个人中心',
    chip: 'Phase 2',
  },
};

export function AppHeader({
  activeTab,
  onOpenSearch,
}: {
  activeTab: TabKey;
  onOpenSearch?: () => void;
}) {
  const content = descriptions[activeTab];

  return (
    <header className="app-header">
      <div>
        <p className="eyebrow">{content.eyebrow}</p>
        <h1>{content.title}</h1>
      </div>
      <div className="app-header-actions">
        {onOpenSearch && (
          <button
            type="button"
            className="app-header-search-button"
            onClick={onOpenSearch}
            aria-label="打开搜索"
            title="搜索 (⌘K)"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </button>
        )}
        <span className="header-chip">{content.chip}</span>
      </div>
    </header>
  );
}
