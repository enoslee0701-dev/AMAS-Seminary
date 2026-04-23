import { describe, expect, it } from 'vitest';
import { libraryResources } from '../../data/mockData';
import type { LibraryResource, LibraryRuntimeRecord } from '../../types/app';
import {
  clampLibraryProgress,
  createInitialLibraryRuntime,
  getDownloadedResources,
  getInProgressResources,
  getLibraryOverview,
  getLibraryProgressLabel,
  getLibraryRuntime,
  getRecentViewedResources,
} from './libraryState';

function makeRuntime(
  partial: Partial<LibraryRuntimeRecord[string]> = {},
): LibraryRuntimeRecord[string] {
  return {
    favorite: false,
    viewed: false,
    progressPercent: 0,
    downloaded: false,
    lastViewedAt: null,
    ...partial,
  };
}

describe('clampLibraryProgress', () => {
  it('rounds and clamps values into 0..100', () => {
    expect(clampLibraryProgress(-10)).toBe(0);
    expect(clampLibraryProgress(0)).toBe(0);
    expect(clampLibraryProgress(33.4)).toBe(33);
    expect(clampLibraryProgress(66.6)).toBe(67);
    expect(clampLibraryProgress(120)).toBe(100);
  });

  it('returns 0 for non-finite values', () => {
    expect(clampLibraryProgress(Number.NaN)).toBe(0);
    expect(clampLibraryProgress(Number.POSITIVE_INFINITY)).toBe(0);
    expect(clampLibraryProgress(Number.NEGATIVE_INFINITY)).toBe(0);
  });
});

describe('getLibraryProgressLabel', () => {
  it('maps progress buckets to Chinese labels', () => {
    expect(getLibraryProgressLabel(0)).toBe('未开始');
    expect(getLibraryProgressLabel(5)).toBe('刚开始');
    expect(getLibraryProgressLabel(40)).toBe('阅读中');
    expect(getLibraryProgressLabel(74)).toBe('阅读中');
    expect(getLibraryProgressLabel(75)).toBe('接近完成');
    expect(getLibraryProgressLabel(99)).toBe('接近完成');
    expect(getLibraryProgressLabel(100)).toBe('已完成');
    expect(getLibraryProgressLabel(150)).toBe('已完成');
  });
});

describe('createInitialLibraryRuntime / getLibraryRuntime', () => {
  it('creates a default entry for every resource', () => {
    const record = createInitialLibraryRuntime(libraryResources);
    expect(Object.keys(record)).toHaveLength(libraryResources.length);
    for (const resource of libraryResources) {
      expect(record[resource.id]).toEqual({
        favorite: false,
        viewed: false,
        progressPercent: 0,
        downloaded: false,
        lastViewedAt: null,
      });
    }
  });

  it('returns a safe default when the record has no entry for the id', () => {
    const record: LibraryRuntimeRecord = {};
    expect(getLibraryRuntime('missing', record)).toEqual({
      favorite: false,
      viewed: false,
      progressPercent: 0,
      downloaded: false,
      lastViewedAt: null,
    });
  });

  it('returns the stored entry when present', () => {
    const record: LibraryRuntimeRecord = {
      'lib-1': makeRuntime({ favorite: true, viewed: true, progressPercent: 42 }),
    };
    expect(getLibraryRuntime('lib-1', record)).toMatchObject({
      favorite: true,
      viewed: true,
      progressPercent: 42,
    });
  });
});

describe('getRecentViewedResources', () => {
  const runtime: LibraryRuntimeRecord = {
    'lib-1': makeRuntime({ viewed: true, lastViewedAt: '2024-01-01T10:00:00.000Z' }),
    'lib-2': makeRuntime({ viewed: true, lastViewedAt: '2024-01-03T10:00:00.000Z' }),
    'lib-3': makeRuntime({ viewed: true, lastViewedAt: '2024-01-02T10:00:00.000Z' }),
    // lib-4 has no lastViewedAt -> excluded
    'lib-4': makeRuntime({ favorite: true }),
  };

  it('orders resources by most recent lastViewedAt and drops unviewed ones', () => {
    const result = getRecentViewedResources(libraryResources, runtime);
    expect(result.map((r) => r.id)).toEqual(['lib-2', 'lib-3', 'lib-1']);
  });

  it('respects the limit parameter', () => {
    const result = getRecentViewedResources(libraryResources, runtime, 2);
    expect(result.map((r) => r.id)).toEqual(['lib-2', 'lib-3']);
  });

  it('returns an empty list when no resources have been viewed', () => {
    expect(getRecentViewedResources(libraryResources, {})).toEqual([]);
  });
});

describe('getDownloadedResources', () => {
  const runtime: LibraryRuntimeRecord = {
    'lib-1': makeRuntime({ downloaded: true, lastViewedAt: '2024-01-01T10:00:00.000Z' }),
    'lib-2': makeRuntime({ downloaded: false, lastViewedAt: '2024-01-05T10:00:00.000Z' }),
    'lib-3': makeRuntime({ downloaded: true, lastViewedAt: '2024-01-04T10:00:00.000Z' }),
    'lib-4': makeRuntime({ downloaded: true, lastViewedAt: null }),
  };

  it('returns only downloaded resources, sorted by lastViewedAt desc', () => {
    const result = getDownloadedResources(libraryResources, runtime);
    expect(result.map((r) => r.id)).toEqual(['lib-3', 'lib-1', 'lib-4']);
  });

  it('honours an explicit limit', () => {
    const result = getDownloadedResources(libraryResources, runtime, 1);
    expect(result.map((r) => r.id)).toEqual(['lib-3']);
  });
});

describe('getInProgressResources', () => {
  const runtime: LibraryRuntimeRecord = {
    'lib-1': makeRuntime({ progressPercent: 30, lastViewedAt: '2024-01-01T10:00:00.000Z' }),
    'lib-2': makeRuntime({ progressPercent: 0, lastViewedAt: '2024-01-02T10:00:00.000Z' }),
    'lib-3': makeRuntime({ progressPercent: 100, lastViewedAt: '2024-01-03T10:00:00.000Z' }),
    'lib-4': makeRuntime({ progressPercent: 55, lastViewedAt: '2024-01-04T10:00:00.000Z' }),
  };

  it('excludes 0% and 100% and sorts by lastViewedAt desc', () => {
    const result = getInProgressResources(libraryResources, runtime);
    expect(result.map((r) => r.id)).toEqual(['lib-4', 'lib-1']);
  });
});

describe('getLibraryOverview', () => {
  it('counts favorites, viewed, in-progress (0<p<100), and downloaded', () => {
    const record: LibraryRuntimeRecord = {
      'lib-1': makeRuntime({
        favorite: true,
        viewed: true,
        progressPercent: 100,
        downloaded: true,
      }),
      'lib-2': makeRuntime({ favorite: true, progressPercent: 50 }),
      'lib-3': makeRuntime({ viewed: true, progressPercent: 0 }),
      'lib-4': makeRuntime({ progressPercent: 75, downloaded: true }),
    };

    expect(getLibraryOverview(record)).toEqual({
      favoriteCount: 2,
      viewedCount: 2,
      inProgressCount: 2,
      downloadedCount: 2,
    });
  });

  it('handles an empty record', () => {
    expect(getLibraryOverview({})).toEqual({
      favoriteCount: 0,
      viewedCount: 0,
      inProgressCount: 0,
      downloadedCount: 0,
    });
  });
});

describe('integration with seed resources', () => {
  it('can combine initial runtime and overview reporting', () => {
    const resources: LibraryResource[] = libraryResources;
    const record = createInitialLibraryRuntime(resources);

    expect(getLibraryOverview(record)).toEqual({
      favoriteCount: 0,
      viewedCount: 0,
      inProgressCount: 0,
      downloadedCount: 0,
    });

    record['lib-1'] = {
      ...record['lib-1'],
      viewed: true,
      progressPercent: 42,
      lastViewedAt: '2024-02-01T00:00:00.000Z',
    };

    expect(getLibraryOverview(record).viewedCount).toBe(1);
    expect(getLibraryOverview(record).inProgressCount).toBe(1);
    expect(getRecentViewedResources(resources, record).map((r) => r.id)).toEqual(['lib-1']);
  });
});
