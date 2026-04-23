import { beforeEach, describe, expect, it, vi } from 'vitest';
import { courses } from '../../data/mockData';
import type {
  CourseItem,
  CourseRuntimeRecord,
  CourseRuntimeState,
  LibraryRuntimeRecord,
} from '../../types/app';
import {
  buildDisplayCourse,
  buildDisplayCourses,
  calculateCourseProgress,
  completeNextPendingLesson,
  createInitialCourseRuntime,
  formatLastStudiedAt,
  getCompletedLessonsCount,
  getContinueLearningCourses,
  getCourseMaterialStatus,
  getCourseMaterialsOverview,
  getCoursePrimaryLinkedResource,
  getCourseRecentActivity,
  getCourseRuntime,
  getLearningOverview,
  getViewedMaterialsCount,
  markCurrentLesson,
  resolveRecentLesson,
  setDetailTab,
  toggleLessonCompleted,
  toggleMaterialViewed,
} from './courseState';

const actsCourse = courses.find((course) => course.id === 'course-acts')!;
const corCourse = courses.find((course) => course.id === 'course-corinthians')!;
const pastoralCourse = courses.find((course) => course.id === 'course-pastoral-care')!;
const leadershipCourse = courses.find((course) => course.id === 'course-leadership')!;

function freshRuntime(course: CourseItem = actsCourse): CourseRuntimeState {
  return createInitialCourseRuntime([course])[course.id];
}

beforeEach(() => {
  vi.useRealTimers();
});

describe('createInitialCourseRuntime', () => {
  it('seeds completedLessonIds from the syllabus and picks the first pending as current', () => {
    const record = createInitialCourseRuntime([actsCourse]);
    const runtime = record[actsCourse.id];
    expect(runtime.completedLessonIds).toEqual(['acts-1', 'acts-2', 'acts-3']);
    expect(runtime.currentLessonId).toBe('acts-4');
    expect(runtime.viewedMaterialIds).toEqual([]);
    expect(runtime.lastStudiedAt).toBeNull();
    expect(runtime.lastOpenedTab).toBe('overview');
  });

  it('falls back to the first lesson when all are pending', () => {
    const record = createInitialCourseRuntime([leadershipCourse]);
    expect(record[leadershipCourse.id].currentLessonId).toBe('ld-1');
    expect(record[leadershipCourse.id].completedLessonIds).toEqual([]);
  });
});

describe('getCourseRuntime', () => {
  it('returns a fallback when the record is missing the course entry', () => {
    const runtime = getCourseRuntime(actsCourse, {});
    expect(runtime.currentLessonId).toBe('acts-4');
    expect(runtime.completedLessonIds).toEqual(['acts-1', 'acts-2', 'acts-3']);
  });

  it('deduplicates completed and viewed material ids', () => {
    const record: CourseRuntimeRecord = {
      [actsCourse.id]: {
        currentLessonId: 'acts-2',
        completedLessonIds: ['acts-1', 'acts-1', 'acts-2'],
        viewedMaterialIds: ['acts-m1', 'acts-m1'],
        lastStudiedAt: null,
        lastOpenedTab: 'syllabus',
      },
    };
    const runtime = getCourseRuntime(actsCourse, record);
    expect(runtime.completedLessonIds).toEqual(['acts-1', 'acts-2']);
    expect(runtime.viewedMaterialIds).toEqual(['acts-m1']);
    expect(runtime.lastOpenedTab).toBe('syllabus');
  });
});

describe('calculateCourseProgress / getCompletedLessonsCount', () => {
  it('calculates a rounded percentage from completed lessons', () => {
    const runtime = freshRuntime(actsCourse);
    expect(calculateCourseProgress(actsCourse, runtime)).toBe(60); // 3 of 5
    expect(getCompletedLessonsCount(runtime)).toBe(3);
  });

  it('returns 0 when the syllabus is empty', () => {
    const emptyCourse: CourseItem = { ...actsCourse, syllabus: [] };
    const runtime: CourseRuntimeState = {
      currentLessonId: null,
      completedLessonIds: [],
      viewedMaterialIds: [],
      lastStudiedAt: null,
      lastOpenedTab: 'overview',
    };
    expect(calculateCourseProgress(emptyCourse, runtime)).toBe(0);
  });
});

describe('completeNextPendingLesson', () => {
  it('advances currentLessonId to the next pending lesson and appends to completed', () => {
    vi.setSystemTime(new Date('2024-06-01T12:00:00.000Z'));
    const runtime = freshRuntime(actsCourse);
    const next = completeNextPendingLesson(actsCourse, runtime);
    expect(next.completedLessonIds).toEqual(['acts-1', 'acts-2', 'acts-3', 'acts-4']);
    expect(next.currentLessonId).toBe('acts-5');
    expect(next.lastStudiedAt).toBe('2024-06-01T12:00:00.000Z');
  });

  it('stays on the final lesson once the syllabus is exhausted', () => {
    const runtime: CourseRuntimeState = {
      currentLessonId: 'acts-5',
      completedLessonIds: ['acts-1', 'acts-2', 'acts-3', 'acts-4'],
      viewedMaterialIds: [],
      lastStudiedAt: null,
      lastOpenedTab: 'overview',
    };
    const next = completeNextPendingLesson(actsCourse, runtime);
    expect(next.completedLessonIds).toEqual(['acts-1', 'acts-2', 'acts-3', 'acts-4', 'acts-5']);
    expect(next.currentLessonId).toBe('acts-5');
  });

  it('is a no-op when all lessons are completed', () => {
    const runtime: CourseRuntimeState = {
      currentLessonId: 'acts-5',
      completedLessonIds: actsCourse.syllabus.map((l) => l.id),
      viewedMaterialIds: [],
      lastStudiedAt: '2024-06-01T12:00:00.000Z',
      lastOpenedTab: 'overview',
    };
    expect(completeNextPendingLesson(actsCourse, runtime)).toBe(runtime);
  });
});

describe('toggleLessonCompleted / markCurrentLesson / toggleMaterialViewed', () => {
  it('toggleLessonCompleted adds then removes a lesson and stamps lastStudiedAt', () => {
    vi.setSystemTime(new Date('2024-06-02T09:00:00.000Z'));
    const runtime = freshRuntime(actsCourse);
    const afterAdd = toggleLessonCompleted(runtime, 'acts-4');
    expect(afterAdd.completedLessonIds).toContain('acts-4');
    expect(afterAdd.currentLessonId).toBe('acts-4');
    expect(afterAdd.lastStudiedAt).toBe('2024-06-02T09:00:00.000Z');

    const afterRemove = toggleLessonCompleted(afterAdd, 'acts-4');
    expect(afterRemove.completedLessonIds).not.toContain('acts-4');
    expect(afterRemove.currentLessonId).toBe('acts-4');
  });

  it('markCurrentLesson updates the current lesson id', () => {
    const runtime = freshRuntime(actsCourse);
    const next = markCurrentLesson(runtime, 'acts-2');
    expect(next.currentLessonId).toBe('acts-2');
    expect(next.completedLessonIds).toEqual(runtime.completedLessonIds);
  });

  it('toggleMaterialViewed adds then removes a material id', () => {
    const runtime = freshRuntime(actsCourse);
    const added = toggleMaterialViewed(runtime, 'acts-m2');
    expect(added.viewedMaterialIds).toEqual(['acts-m2']);
    const removed = toggleMaterialViewed(added, 'acts-m2');
    expect(removed.viewedMaterialIds).toEqual([]);
  });
});

describe('setDetailTab', () => {
  it('updates only the lastOpenedTab field', () => {
    const runtime = freshRuntime(actsCourse);
    const next = setDetailTab(runtime, 'materials');
    expect(next.lastOpenedTab).toBe('materials');
    // Does NOT stamp lastStudiedAt.
    expect(next.lastStudiedAt).toBe(runtime.lastStudiedAt);
  });
});

describe('resolveRecentLesson', () => {
  it('returns the title of the current lesson when present', () => {
    const runtime = freshRuntime(actsCourse);
    expect(resolveRecentLesson(actsCourse, runtime)).toBe('保罗第二次宣教旅程');
  });

  it('falls back to the latest completed lesson when current is missing', () => {
    const runtime: CourseRuntimeState = {
      currentLessonId: null,
      completedLessonIds: ['acts-1', 'acts-2'],
      viewedMaterialIds: [],
      lastStudiedAt: null,
      lastOpenedTab: 'overview',
    };
    expect(resolveRecentLesson(actsCourse, runtime)).toBe('安提阿教会与宣教团队形成');
  });

  it('falls back to the first pending lesson when nothing else matches', () => {
    const runtime: CourseRuntimeState = {
      currentLessonId: null,
      completedLessonIds: [],
      viewedMaterialIds: [],
      lastStudiedAt: null,
      lastOpenedTab: 'overview',
    };
    expect(resolveRecentLesson(actsCourse, runtime)).toBe('耶路撒冷教会与差遣起点');
  });
});

describe('getCourseMaterialStatus / getCourseMaterialsOverview / getViewedMaterialsCount', () => {
  it('derives viewed/downloaded/progress for a material linked to library', () => {
    const material = actsCourse.materials.find((m) => m.id === 'acts-m1')!;
    const runtime = freshRuntime(actsCourse);
    const libraryRuntime: LibraryRuntimeRecord = {
      'lib-1': {
        favorite: false,
        viewed: true,
        progressPercent: 42,
        downloaded: true,
        lastViewedAt: '2024-06-01T10:00:00.000Z',
      },
    };
    const status = getCourseMaterialStatus(material, runtime, libraryRuntime);
    expect(status.viewed).toBe(true);
    expect(status.downloaded).toBe(true);
    expect(status.progressPercent).toBe(42);
    expect(status.progressLabel).toBe('阅读中');
    expect(status.linkedResourceId).toBe('lib-1');
  });

  it('still marks a material viewed if it is tracked in the course runtime', () => {
    const material = actsCourse.materials.find((m) => m.id === 'acts-m2')!;
    const runtime: CourseRuntimeState = {
      ...freshRuntime(actsCourse),
      viewedMaterialIds: ['acts-m2'],
    };
    const status = getCourseMaterialStatus(material, runtime);
    expect(status.viewed).toBe(true);
    expect(status.linkedResourceId).toBeNull();
  });

  it('summarises viewed/linked/in-progress/downloaded across course materials', () => {
    const runtime: CourseRuntimeState = {
      ...freshRuntime(actsCourse),
      viewedMaterialIds: ['acts-m3'],
    };
    const libraryRuntime: LibraryRuntimeRecord = {
      'lib-1': {
        favorite: false,
        viewed: true,
        progressPercent: 60,
        downloaded: true,
        lastViewedAt: '2024-06-01T10:00:00.000Z',
      },
    };
    const overview = getCourseMaterialsOverview(actsCourse, runtime, libraryRuntime);
    expect(overview).toEqual({
      viewedCount: 2, // acts-m1 via library, acts-m3 via runtime
      linkedCount: 1, // only acts-m1 is linked
      inProgressCount: 1,
      downloadedCount: 1,
    });
    expect(getViewedMaterialsCount(actsCourse, runtime, libraryRuntime)).toBe(2);
  });
});

describe('getCoursePrimaryLinkedResource', () => {
  it('returns null when no materials link to the library', () => {
    const runtime = freshRuntime(pastoralCourse);
    // Use a course whose linked resource is not present in libraryResources? pastoral has lib-2.
    // Use a stripped course with no linked materials to exercise the null branch.
    const stripped: CourseItem = {
      ...actsCourse,
      materials: actsCourse.materials.map((m) => ({ ...m, libraryResourceId: undefined })),
    };
    expect(getCoursePrimaryLinkedResource(stripped, runtime, {})).toBeNull();
  });

  it('prefers in-progress materials over merely downloaded or viewed ones', () => {
    const runtime = freshRuntime(actsCourse);
    const libraryRuntime: LibraryRuntimeRecord = {
      'lib-1': {
        favorite: false,
        viewed: false,
        progressPercent: 45,
        downloaded: false,
        lastViewedAt: '2024-06-01T10:00:00.000Z',
      },
    };
    const primary = getCoursePrimaryLinkedResource(actsCourse, runtime, libraryRuntime);
    expect(primary).not.toBeNull();
    expect(primary!.resourceId).toBe('lib-1');
    expect(primary!.progressPercent).toBe(45);
    expect(primary!.ctaLabel).toBe('继续资料');
    expect(primary!.meta).toContain('阅读中');
  });

  it('produces a "再次查看" CTA when the linked resource is completed', () => {
    const runtime = freshRuntime(corCourse);
    const libraryRuntime: LibraryRuntimeRecord = {
      'lib-3': {
        favorite: false,
        viewed: true,
        progressPercent: 100,
        downloaded: false,
        lastViewedAt: '2024-06-01T11:00:00.000Z',
      },
    };
    const primary = getCoursePrimaryLinkedResource(corCourse, runtime, libraryRuntime);
    expect(primary).not.toBeNull();
    expect(primary!.ctaLabel).toBe('再次查看');
  });
});

describe('getCourseRecentActivity', () => {
  it('returns a not-yet-started activity when there is no history', () => {
    const runtime = freshRuntime(leadershipCourse);
    const activity = getCourseRecentActivity(leadershipCourse, runtime, {});
    expect(activity).toMatchObject({
      at: null,
      label: '尚未学习',
      source: null,
    });
    expect(activity.detail).toContain(leadershipCourse.title);
  });

  it('reports course-level activity when only the course has been studied', () => {
    const runtime: CourseRuntimeState = {
      ...freshRuntime(actsCourse),
      lastStudiedAt: '2024-06-01T12:00:00.000Z',
    };
    const activity = getCourseRecentActivity(actsCourse, runtime, {});
    expect(activity.source).toBe('course');
    expect(activity.at).toBe('2024-06-01T12:00:00.000Z');
    expect(activity.detail).toContain('最近停在');
  });

  it('prefers the linked resource when its lastViewedAt is more recent', () => {
    const runtime: CourseRuntimeState = {
      ...freshRuntime(actsCourse),
      lastStudiedAt: '2024-06-01T10:00:00.000Z',
    };
    const libraryRuntime: LibraryRuntimeRecord = {
      'lib-1': {
        favorite: false,
        viewed: true,
        progressPercent: 42,
        downloaded: false,
        lastViewedAt: '2024-06-02T10:00:00.000Z',
      },
    };
    const activity = getCourseRecentActivity(actsCourse, runtime, libraryRuntime);
    expect(activity.source).toBe('resource');
    expect(activity.resourceId).toBe('lib-1');
    expect(activity.at).toBe('2024-06-02T10:00:00.000Z');
  });
});

describe('buildDisplayCourse / buildDisplayCourses', () => {
  it('combines runtime, materials overview, primary resource, and activity into a display course', () => {
    const record: CourseRuntimeRecord = {
      [actsCourse.id]: {
        currentLessonId: 'acts-4',
        completedLessonIds: ['acts-1', 'acts-2', 'acts-3'],
        viewedMaterialIds: ['acts-m2'],
        lastStudiedAt: '2024-06-01T12:00:00.000Z',
        lastOpenedTab: 'overview',
      },
    };
    const libraryRuntime: LibraryRuntimeRecord = {
      'lib-1': {
        favorite: false,
        viewed: true,
        progressPercent: 50,
        downloaded: true,
        lastViewedAt: '2024-06-01T13:00:00.000Z',
      },
    };

    const display = buildDisplayCourse(actsCourse, record, libraryRuntime);
    expect(display.id).toBe(actsCourse.id);
    expect(display.progressValue).toBe(60);
    expect(display.completedLessonsCount).toBe(3);
    expect(display.linkedMaterialsCount).toBe(1);
    expect(display.downloadedMaterialsCount).toBe(1);
    expect(display.inProgressMaterialsCount).toBe(1);
    expect(display.viewedMaterialsCount).toBeGreaterThanOrEqual(2);
    expect(display.primaryLinkedResource?.resourceId).toBe('lib-1');
    expect(display.recentLessonLabel).toBe('保罗第二次宣教旅程');
    expect(display.lastActivityAt).toBe('2024-06-01T13:00:00.000Z');
    expect(display.lastActivitySource).toBe('resource');
    expect(display.lastActivityResourceId).toBe('lib-1');
  });

  it('builds a list when given multiple courses', () => {
    const record = createInitialCourseRuntime(courses);
    const displays = buildDisplayCourses(courses, record);
    expect(displays).toHaveLength(courses.length);
    displays.forEach((d, index) => {
      expect(d.id).toBe(courses[index].id);
    });
  });
});

describe('getContinueLearningCourses / getLearningOverview', () => {
  it('sorts by most recent lastActivityAt and applies the limit', () => {
    const record: CourseRuntimeRecord = {
      [actsCourse.id]: {
        currentLessonId: 'acts-4',
        completedLessonIds: ['acts-1', 'acts-2', 'acts-3'],
        viewedMaterialIds: [],
        lastStudiedAt: '2024-06-03T09:00:00.000Z',
        lastOpenedTab: 'overview',
      },
      [corCourse.id]: {
        currentLessonId: 'cor-3',
        completedLessonIds: ['cor-1', 'cor-2'],
        viewedMaterialIds: [],
        lastStudiedAt: '2024-06-01T09:00:00.000Z',
        lastOpenedTab: 'overview',
      },
      [pastoralCourse.id]: {
        currentLessonId: 'pc-2',
        completedLessonIds: ['pc-1'],
        viewedMaterialIds: [],
        lastStudiedAt: '2024-06-02T09:00:00.000Z',
        lastOpenedTab: 'overview',
      },
      [leadershipCourse.id]: createInitialCourseRuntime([leadershipCourse])[leadershipCourse.id],
    };

    const displays = buildDisplayCourses(courses, record);
    const continueList = getContinueLearningCourses(displays);
    expect(continueList.map((c) => c.id)).toEqual([actsCourse.id, pastoralCourse.id]);

    const overview = getLearningOverview(displays);
    expect(overview.recentCourseId).toBe(actsCourse.id);
    expect(overview.recentCourseTitle).toBe(actsCourse.title);
    // activeCourseCount: courses with progress strictly between 0 and 100
    expect(overview.activeCourseCount).toBeGreaterThanOrEqual(3);
    expect(overview.completedLessonCount).toBe(3 + 2 + 1);
  });

  it('returns the "尚无最近学习记录" placeholder when nothing has been studied', () => {
    const record = createInitialCourseRuntime(courses);
    const displays = buildDisplayCourses(courses, record);
    const overview = getLearningOverview(displays);
    expect(overview.recentCourseId).toBeNull();
    expect(overview.recentCourseTitle).toBe('尚无最近学习记录');
  });
});

describe('formatLastStudiedAt', () => {
  it('returns a fallback label when value is null', () => {
    expect(formatLastStudiedAt(null)).toBe('尚未学习');
  });

  it('formats an ISO string as a localized date string', () => {
    const formatted = formatLastStudiedAt('2024-06-01T12:30:00.000Z');
    // The exact output depends on the runner locale/timezone; we only assert
    // that we get a non-empty string that is not the "not yet" fallback.
    expect(typeof formatted).toBe('string');
    expect(formatted.length).toBeGreaterThan(0);
    expect(formatted).not.toBe('尚未学习');
  });
});
