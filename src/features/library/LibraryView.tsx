import { useMemo, useState } from 'react';
import { libraryResources } from '../../data/mockData';
import {
  CommunityPostPreview,
  LibraryCategory,
  LibraryResource,
  LibraryRuntimeRecord,
  LibraryRuntimeState,
  RuntimeSyncState,
} from '../../types/app';
import { DisplayCourse } from '../courses/courseState';

// ---- Legacy AppShell prop bag --------------------------------------------
// The rewritten Library tab only needs a small slice of the old prop bag, but
// AppShell still passes the full set. Accept everything, consume what we use,
// let the rest type-check silently.

type LibraryViewRequiredProps = {
  onSelectResource: (resourceId: string | null) => void;
  selectedResourceId: string | null;
};

type LegacyLibraryProps = {
  storageScopeKey?: unknown;
  runtimeRecord?: LibraryRuntimeRecord;
  displayCourses?: DisplayCourse[];
  onUpdateRuntime?: (
    resourceId: string,
    updater: (current: LibraryRuntimeState) => LibraryRuntimeState,
    source?: 'view' | 'favorite' | 'download' | 'restore',
  ) => void;
  runtimeSyncState?: RuntimeSyncState | null;
  onOpenCourse?: (courseId: string) => void;
  onOpenCommunityCourse?: (courseId: string, options?: { mode?: 'feed' | 'compose'; draft?: string }) => void;
  communityPosts?: CommunityPostPreview[];
  onOpenResource?: (resourceId: string) => void;
};

// ---- Format / category dictionaries --------------------------------------

const formatLabel: Record<LibraryResource['format'], string> = {
  eBook: '电子书',
  Journal: '期刊',
  Audio: '有声书',
  Archive: '档案',
};

const formatBadgeVariant: Record<LibraryResource['format'], string> = {
  eBook: 'library-v2-resource-badge--ebook',
  Journal: 'library-v2-resource-badge--journal',
  Audio: 'library-v2-resource-badge--audio',
  Archive: 'library-v2-resource-badge--archive',
};

const formatCoverTone: Record<LibraryResource['format'], string> = {
  eBook: 'library-v2-resource-cover--ebook',
  Journal: 'library-v2-resource-cover--journal',
  Audio: 'library-v2-resource-cover--audio',
  Archive: 'library-v2-resource-cover--archive',
};

const categoryChips: Array<{ key: 'all' | LibraryCategory; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'featured', label: '精选导读' },
  { key: 'research', label: '研究资料' },
  { key: 'audio', label: '音频内容' },
  { key: 'archive', label: '院史档案' },
];

// ---- Icons ---------------------------------------------------------------

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const BookIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <path
      d="M4 5.5A1.5 1.5 0 0 1 5.5 4H19v14H5.5A1.5 1.5 0 0 1 4 16.5V5.5Zm0 11A1.5 1.5 0 0 1 5.5 15H19v4H5.5A1.5 1.5 0 0 1 4 17.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ArchiveIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <rect x="3" y="4" width="18" height="4" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path
      d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

const ResourceBookIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <path
      d="M6 4h10a2 2 0 0 1 2 2v14H8a2 2 0 0 1-2-2V4Zm0 0v14M10 8h4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ChevronRightIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const AiBotIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <rect x="4" y="7" width="16" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M12 4v3M9 12h.01M15 12h.01M9 16h6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="12" cy="3" r="0.8" fill="currentColor" />
  </svg>
);

// ---- Component -----------------------------------------------------------

export function LibraryView(props: LibraryViewRequiredProps & LegacyLibraryProps) {
  const { onSelectResource, onOpenResource } = props;
  const [search, setSearch] = useState('');

  const sortedResources = useMemo(
    () =>
      [...libraryResources].sort((left, right) => {
        const leftTime = new Date(left.updatedAt).getTime();
        const rightTime = new Date(right.updatedAt).getTime();
        return rightTime - leftTime;
      }),
    [],
  );

  const [categoryFilter, setCategoryFilter] = useState<'all' | LibraryCategory>('all');

  const visibleResources = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return sortedResources.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (!keyword) {
        return true;
      }
      return [item.title, item.author, item.summary].join(' ').toLowerCase().includes(keyword);
    });
  }, [categoryFilter, search, sortedResources]);

  const handleOpenResource = (resourceId: string) => {
    if (onOpenResource) {
      onOpenResource(resourceId);
      return;
    }
    // Fallback: drive the existing AppShell selection route so the detail
    // view still resolves even if only the old callback is wired.
    onSelectResource(resourceId);
  };

  const handleOpenAiTutor = () => {
    // Placeholder feature — the AI tutor screen is not built yet. Surface a
    // friendly notice so the button feels alive, and log a hint for dev.
    if (typeof window !== 'undefined') {
      console.info('[AMAS] AI 神学助教 placeholder invoked');
      window.alert('AI 神学助教即将上线');
    }
  };

  return (
    <section className="library-v2-page">
      <div className="library-v2-hero">
        <div className="library-v2-hero-copy">
          <h1 className="library-v2-hero-title">AMAS 电子图书馆</h1>
          <p className="library-v2-hero-subtitle">访问超过 5,000 份神学学术资源</p>
        </div>
        <label className="library-v2-search" htmlFor="library-v2-search-input">
          <span className="library-v2-search-icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            id="library-v2-search-input"
            className="library-v2-search-input"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索书名、作者或神学主题..."
            aria-label="搜索图书馆资源"
          />
        </label>
        <button
          type="button"
          className="library-v2-ai-button"
          onClick={handleOpenAiTutor}
          aria-label="打开 AI 神学助教"
        >
          <span className="library-v2-ai-button-icon" aria-hidden="true">
            <AiBotIcon />
          </span>
          <span>AI 神学助教</span>
        </button>
      </div>

      <div className="library-v2-stat-grid">
        <article className="library-v2-stat-card">
          <span className="library-v2-stat-icon library-v2-stat-icon--books" aria-hidden="true">
            <BookIcon />
          </span>
          <span className="library-v2-stat-copy">
            <span className="library-v2-stat-label">神学藏书</span>
            <strong className="library-v2-stat-value">3200+ 册</strong>
          </span>
        </article>
        <article className="library-v2-stat-card">
          <span className="library-v2-stat-icon library-v2-stat-icon--archive" aria-hidden="true">
            <ArchiveIcon />
          </span>
          <span className="library-v2-stat-copy">
            <span className="library-v2-stat-label">宣教资料库</span>
            <strong className="library-v2-stat-value">1800+ 册</strong>
          </span>
        </article>
      </div>

      <div className="library-v2-section-head">
        <h2 className="library-v2-section-title">最近更新资源</h2>
      </div>

      <div className="library-v2-resource-list">
        {visibleResources.length > 0 ? (
          visibleResources.map((resource) => (
            <button
              key={resource.id}
              type="button"
              className="library-v2-resource-card"
              onClick={() => handleOpenResource(resource.id)}
            >
              <span
                className={`library-v2-resource-cover ${formatCoverTone[resource.format]}`}
                aria-hidden="true"
              >
                <ResourceBookIcon />
              </span>
              <span className="library-v2-resource-copy">
                <strong className="library-v2-resource-title">{resource.title}</strong>
                <span className="library-v2-resource-author">{resource.author}</span>
                <span className={`library-v2-resource-badge ${formatBadgeVariant[resource.format]}`}>
                  {formatLabel[resource.format]}
                </span>
              </span>
              <span className="library-v2-resource-chevron" aria-hidden="true">
                <ChevronRightIcon />
              </span>
            </button>
          ))
        ) : (
          <div className="library-v2-empty">
            <strong>没有匹配的资源</strong>
            <span>试试更换关键词，或清空搜索查看全部资源。</span>
          </div>
        )}
      </div>

      <div className="library-v2-category-chips" role="tablist" aria-label="按类别筛选">
        {categoryChips.map((chip) => {
          const active = categoryFilter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`library-v2-category-chip ${active ? 'library-v2-category-chip--active' : ''}`}
              onClick={() => setCategoryFilter(chip.key)}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
