import {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useNavigation } from '../../context/NavigationProvider';
import { useDomain } from '../../context/DomainProvider';
import {
  communityContacts,
  communityVoiceRooms as defaultVoiceRooms,
  courses,
  libraryResources,
} from '../../data/mockData';
import {
  SearchResult,
  SearchResultType,
  buildSearchIndex,
  searchAll,
} from './searchIndex';

const SECTION_ORDER: SearchResultType[] = [
  'course',
  'library',
  'post',
  'voice-room',
  'contact',
];

const SECTION_LABELS: Record<SearchResultType, string> = {
  course: '课程',
  library: '图书馆',
  post: '校友动态',
  'voice-room': '语音房',
  contact: '通讯录',
};

const SECTION_TYPE_LABELS: Record<SearchResultType, string> = {
  course: '课程',
  library: '资源',
  post: '动态',
  'voice-room': '语音房',
  contact: '联系人',
};

const PER_GROUP_LIMIT = 6;
const DEBOUNCE_MS = 100;

export function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigation();
  const domain = useDomain();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Build index from current domain state where available, falling back to
  // the static mockData (covers posts and rooms that may have local edits).
  const index = useMemo(
    () =>
      buildSearchIndex({
        courses,
        libraryResources,
        communityPosts: domain?.posts ?? [],
        communityVoiceRooms: domain?.voiceRooms ?? defaultVoiceRooms,
        communityContacts,
      }),
    [domain?.posts, domain?.voiceRooms],
  );

  // Reset query each time the overlay re-opens, and focus the input.
  useEffect(() => {
    if (open) {
      setQuery('');
      setDebouncedQuery('');
      // Defer focus until after the panel paints.
      const handle = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(handle);
    }
    return undefined;
  }, [open]);

  // Debounce query updates so we don't re-score on every keystroke.
  useEffect(() => {
    if (!open) return undefined;
    const handle = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [query, open]);

  // ESC closes.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const ranked = useMemo(() => {
    if (!open) return [] as SearchResult[];
    return searchAll(index, debouncedQuery);
  }, [index, debouncedQuery, open]);

  const grouped = useMemo(() => {
    const out: Record<SearchResultType, SearchResult[]> = {
      course: [],
      library: [],
      post: [],
      'voice-room': [],
      contact: [],
    };
    for (const item of ranked) {
      out[item.type].push(item);
    }
    return out;
  }, [ranked]);

  const handleSelect = useCallback(
    (result: SearchResult) => {
      switch (result.type) {
        case 'course':
          nav.setActiveTab('courses');
          nav.selectCourse(result.id);
          break;
        case 'library':
          nav.setActiveTab('library');
          nav.selectResource(result.id);
          break;
        case 'post': {
          // Try to forward to the originating course feed if we can find one.
          const post = (domain?.posts ?? []).find((entry) => entry.id === result.id);
          if (post?.courseId) {
            nav.focusCommunityCourse(post.courseId, { mode: 'feed' });
          } else {
            nav.setActiveTab('community');
          }
          break;
        }
        case 'voice-room':
          // No public navigation API for drilling into a specific room id, so
          // we just switch tabs and let the user pick from the voice-room list.
          nav.setActiveTab('community');
          break;
        case 'contact':
          nav.setActiveTab('community');
          break;
        default:
          nav.setActiveTab('home');
      }
      onClose();
    },
    [nav, onClose, domain?.posts],
  );

  const handleBackdropClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) {
        onClose();
      }
    },
    [onClose],
  );

  const handleInputKey = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (ranked.length > 0) {
          handleSelect(ranked[0]);
        }
      }
    },
    [ranked, handleSelect],
  );

  if (!open) {
    return null;
  }

  const hasQuery = debouncedQuery.trim().length > 0;
  const hasResults = ranked.length > 0;

  return (
    <div
      className="global-search-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="全局搜索"
      onMouseDown={handleBackdropClick}
    >
      <div className="global-search-panel" role="document">
        <div className="global-search-input-row">
          <span className="global-search-magnifier" aria-hidden>
            {magnifierSvg}
          </span>
          <input
            ref={inputRef}
            className="global-search-input"
            type="search"
            value={query}
            placeholder="搜索课程、资源、动态、语音房、联系人…"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKey}
            autoFocus
            aria-label="搜索"
          />
          <button
            type="button"
            className="global-search-close"
            onClick={onClose}
            aria-label="关闭搜索"
          >
            取消
          </button>
        </div>

        <div className="global-search-results" role="listbox">
          {!hasQuery && (
            <p className="global-search-empty">输入关键词开始搜索</p>
          )}

          {hasQuery && !hasResults && (
            <p className="global-search-noresults">未找到匹配的内容</p>
          )}

          {hasQuery &&
            hasResults &&
            SECTION_ORDER.map((type) => {
              const items = grouped[type];
              if (items.length === 0) return null;
              const visible = items.slice(0, PER_GROUP_LIMIT);
              const overflow = items.length - visible.length;
              return (
                <section key={type} className="global-search-section">
                  <h3 className="global-search-section-title">{SECTION_LABELS[type]}</h3>
                  <ul>
                    {visible.map((result) => (
                      <li key={`${result.type}:${result.id}`}>
                        <button
                          type="button"
                          className="global-search-result"
                          onClick={() => handleSelect(result)}
                        >
                          <span className="global-search-result-type">
                            {SECTION_TYPE_LABELS[result.type]}
                          </span>
                          <span className="global-search-result-title">{result.title}</span>
                          {result.subtitle && (
                            <span className="global-search-result-subtitle">{result.subtitle}</span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {overflow > 0 && (
                    <p className="global-search-section-more">查看全部 {items.length} 条</p>
                  )}
                </section>
              );
            })}
        </div>
      </div>
    </div>
  );
}

const magnifierSvg = (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    role="presentation"
  >
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);
