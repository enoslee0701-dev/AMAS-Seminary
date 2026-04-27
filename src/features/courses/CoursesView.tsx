import { ReactNode, useMemo } from 'react';
import { courses } from '../../data/mockData';
import {
  CommunityPostPreview,
  CourseDegree,
  CourseRuntimeRecord,
  CourseRuntimeState,
  LibraryRuntimeRecord,
  LibraryRuntimeState,
  RuntimeSyncState,
} from '../../types/app';
import { useScopedPersistentState } from '../../hooks/usePersistentState';
import { CourseDetailView } from './CourseDetailView';
import { buildDisplayCourses, DisplayCourse } from './courseState';

// ---- Program selector taxonomy ---------------------------------------------
// The Courses top-level view is a program selector (全部 / 学士 / 硕士 / 博士).
// Our data model has four degree values; M.P.Th groups under 硕士 per the
// product brief.

type ProgramFilter = 'all' | 'bachelor' | 'master' | 'doctor';

const programMatches: Record<Exclude<ProgramFilter, 'all'>, CourseDegree[]> = {
  bachelor: ['B.Th'],
  master: ['M.Div', 'M.P.Th'],
  doctor: ['D.Min'],
};

function filterCoursesByProgram(all: DisplayCourse[], program: ProgramFilter): DisplayCourse[] {
  if (program === 'all') return all;
  const degrees = programMatches[program];
  return all.filter((course) => degrees.includes(course.degree));
}

const programHeadings: Record<ProgramFilter, { zh: string; en: string }> = {
  all: { zh: '全部课程', en: 'ALL COURSES' },
  bachelor: { zh: '学士课程', en: 'BACHELOR PROGRAM' },
  master: { zh: '硕士课程', en: 'MASTER PROGRAM' },
  doctor: { zh: '博士课程', en: 'DOCTORAL PROGRAM' },
};

// ---- Icons -----------------------------------------------------------------
// Inline stroke-only SVGs (Lucide-inspired). Each under 500 bytes. Rendered
// white against the gradient card.

function LayersIcon() {
  // All — stacked layers
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
      <path
        d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function OpenBookIcon() {
  // Bachelor — open book
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
      <path
        d="M12 6.5C10 5 7.5 4.5 4 4.5v13c3.5 0 6 .5 8 2m0-15c2-1.5 4.5-2 8-2v13c-3.5 0-6 .5-8 2m0-15v15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GraduationCapIcon() {
  // Master — graduation cap
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
      <path
        d="M22 10 12 5 2 10l10 5 10-5Zm-4 2.5V17c0 1.8-2.7 3-6 3s-6-1.2-6-3v-4.5M21 11v5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SealedDocumentIcon() {
  // Doctoral — document with a seal/star (evokes a tassel/seal motif)
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
      <path
        d="M6 3h8l4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7 0v5h5M9 19l-1.5 2.5L9 21l1 1.5 1-1.5 1.5.5L11 19m-2 0a2 2 0 1 1 4 0 2 2 0 0 1-4 0Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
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

function ChevronLeftIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="m15 6-6 6 6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ---- Program card data -----------------------------------------------------

type ProgramCardDescriptor = {
  key: ProgramFilter;
  zh: string;
  en: string;
  variantClass: string;
  icon: ReactNode;
};

const programCards: ProgramCardDescriptor[] = [
  { key: 'all', zh: '全部课程', en: 'ALL COURSES', variantClass: 'courses-v2-program-card--all', icon: <LayersIcon /> },
  { key: 'bachelor', zh: '学士课程', en: 'BACHELOR PROGRAM', variantClass: 'courses-v2-program-card--bachelor', icon: <OpenBookIcon /> },
  { key: 'master', zh: '硕士课程', en: 'MASTER PROGRAM', variantClass: 'courses-v2-program-card--master', icon: <GraduationCapIcon /> },
  { key: 'doctor', zh: '博士课程', en: 'DOCTORAL PROGRAM', variantClass: 'courses-v2-program-card--doctor', icon: <SealedDocumentIcon /> },
];

// ---- Component -------------------------------------------------------------

export function CoursesView({
  storageScopeKey,
  runtimeRecord,
  libraryRuntimeRecord,
  onUpdateRuntime,
  onUpdateLibraryRuntime,
  runtimeSyncState,
  selectedCourseId,
  onSelectCourse,
  communityPosts,
  onOpenResource,
  onOpenCommunityCourse,
}: {
  storageScopeKey: string;
  runtimeRecord: CourseRuntimeRecord;
  libraryRuntimeRecord: LibraryRuntimeRecord;
  onUpdateRuntime: (courseId: string, updater: (current: CourseRuntimeState) => CourseRuntimeState) => void;
  onUpdateLibraryRuntime: (
    resourceId: string,
    updater: (current: LibraryRuntimeState) => LibraryRuntimeState,
    source?: 'view' | 'favorite' | 'download' | 'restore',
  ) => void;
  runtimeSyncState: RuntimeSyncState | null;
  selectedCourseId: string | null;
  onSelectCourse: (courseId: string | null) => void;
  communityPosts: CommunityPostPreview[];
  onOpenResource: (resourceId: string) => void;
  onOpenCommunityCourse: (courseId: string, options?: { mode?: 'feed' | 'compose'; draft?: string }) => void;
}) {
  // `null` = program selector page; a ProgramFilter = filtered course list.
  const [activeProgram, setActiveProgram] = useScopedPersistentState<ProgramFilter | null>(
    'amas_courses_program',
    storageScopeKey,
    null,
  );

  const displayCourses = useMemo<DisplayCourse[]>(
    () => buildDisplayCourses(courses, runtimeRecord, libraryRuntimeRecord),
    [libraryRuntimeRecord, runtimeRecord],
  );

  const selectedCourse = useMemo<DisplayCourse | null>(() => {
    if (!selectedCourseId) return null;
    return displayCourses.find((course) => course.id === selectedCourseId) ?? null;
  }, [displayCourses, selectedCourseId]);
  const selectedCoursePosts = useMemo(
    () => (selectedCourse ? communityPosts.filter((post) => post.courseId === selectedCourse.id) : []),
    [communityPosts, selectedCourse],
  );

  // Drill all the way into a single course — delegate to CourseDetailView.
  if (selectedCourse) {
    return (
      <CourseDetailView
        course={selectedCourse}
        runtime={selectedCourse.runtime}
        progress={selectedCourse.progressValue}
        recentLesson={selectedCourse.recentLessonLabel}
        onBack={() => onSelectCourse(null)}
        runtimeSyncState={runtimeSyncState}
        onUpdateRuntime={(updater) => onUpdateRuntime(selectedCourse.id, updater)}
        libraryRuntimeRecord={libraryRuntimeRecord}
        onUpdateLibraryRuntime={onUpdateLibraryRuntime}
        onOpenResource={onOpenResource}
        communityPostCount={selectedCoursePosts.length}
        latestCommunityPost={selectedCoursePosts[0] ?? null}
        onOpenCommunity={() => onOpenCommunityCourse(selectedCourse.id)}
        onComposeCommunityPost={(draft) => onOpenCommunityCourse(selectedCourse.id, { mode: 'compose', draft })}
      />
    );
  }

  // Filtered course list — the second-level view.
  if (activeProgram) {
    const heading = programHeadings[activeProgram];
    const filtered = filterCoursesByProgram(displayCourses, activeProgram);

    return (
      <section className="courses-v2-page">
        <div className="courses-v2-back-bar">
          <button
            type="button"
            className="courses-v2-back-btn"
            onClick={() => setActiveProgram(null)}
            aria-label="返回课程体系"
          >
            <ChevronLeftIcon />
            <span>返回</span>
          </button>
          <div className="courses-v2-back-title">
            <strong>{heading.zh}</strong>
            <span>{heading.en}</span>
          </div>
        </div>

        {runtimeSyncState && (
          <p
            className={`backup-feedback ${
              runtimeSyncState.tone === 'error'
                ? 'backup-feedback-error'
                : runtimeSyncState.tone === 'syncing'
                  ? 'backup-feedback-syncing'
                  : 'backup-feedback-success'
            }`}
          >
            {runtimeSyncState.message}
          </p>
        )}

        <div className="courses-v2-course-list">
          {filtered.length > 0 ? (
            filtered.map((course) => (
              <button
                key={course.id}
                type="button"
                className="courses-v2-course-card"
                onClick={() => onSelectCourse(course.id)}
              >
                <span
                  className={`courses-v2-course-cover tone-${course.coverTone}`}
                  aria-hidden="true"
                >
                  {course.degree}
                </span>
                <span className="courses-v2-course-copy">
                  <span className="courses-v2-course-degree">{course.degree}</span>
                  <strong>{course.title}</strong>
                  <span className="courses-v2-course-meta">
                    讲师：{course.instructor} · {course.lessons} 课时
                  </span>
                  <span className="courses-v2-course-summary">{course.summary}</span>
                  <span className="courses-v2-course-progress">
                    <span className="courses-v2-course-progress-bar" aria-hidden="true">
                      <span style={{ width: `${course.progressValue}%` }} />
                    </span>
                    <span className="courses-v2-course-progress-label">
                      {course.progressValue}% · {course.recentLessonLabel}
                    </span>
                  </span>
                </span>
                <span className="courses-v2-course-chevron" aria-hidden="true">
                  <ChevronRightIcon />
                </span>
              </button>
            ))
          ) : (
            <div className="courses-v2-empty">
              <strong>当前阶段暂无课程</strong>
              <span>课程内容将随学期陆续上线。</span>
            </div>
          )}
        </div>
      </section>
    );
  }

  // Program selector — the default top-level view.
  return (
    <section className="courses-v2-page">
      <header className="courses-v2-header">
        <h1 className="courses-v2-header-title">神学课程体系</h1>
        <p className="courses-v2-header-eyebrow">ACADEMIC PROGRAMS</p>
      </header>

      <div className="courses-v2-program-grid">
        {programCards.map((program) => (
          <button
            key={program.key}
            type="button"
            className={`courses-v2-program-card ${program.variantClass}`}
            onClick={() => setActiveProgram(program.key)}
          >
            <span className="courses-v2-program-watermark" aria-hidden="true">
              {program.icon}
            </span>
            <span className="courses-v2-program-icon-wrap" aria-hidden="true">
              <span className="courses-v2-program-icon">{program.icon}</span>
            </span>
            <strong className="courses-v2-program-title">{program.zh}</strong>
            <span className="courses-v2-program-caption">{program.en}</span>
            <span className="courses-v2-program-chevron" aria-hidden="true">
              <ChevronRightIcon />
            </span>
          </button>
        ))}
      </div>

      <article className="courses-v2-intro-card">
        <h2 className="courses-v2-intro-title">课程简介</h2>
        <p className="courses-v2-intro-body">
          从圣经神学到牧养实践，AMAS 课程按学士、硕士、博士三阶段递进设计。在扎实学术与真实工场之间，训练你成为能教导、能牧养、能差传的工人。
        </p>
      </article>
    </section>
  );
}
