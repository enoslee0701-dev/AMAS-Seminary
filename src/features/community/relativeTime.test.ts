import { describe, expect, it } from 'vitest';
import { formatRelativeTime } from './relativeTime';

const now = new Date('2026-04-27T12:00:00.000Z');

describe('formatRelativeTime', () => {
  it('returns 刚刚 for sub-minute deltas', () => {
    const iso = new Date(now.getTime() - 30_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('刚刚');
  });

  it('returns N 分钟前 within the same hour', () => {
    const iso = new Date(now.getTime() - 12 * 60 * 1000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('12 分钟前');
  });

  it('returns N 小时前 within the same day', () => {
    const iso = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('2 小时前');
  });

  it('returns N 天前 within 30 days', () => {
    const iso = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('3 天前');
  });

  it('returns YYYY-MM-DD beyond 30 days', () => {
    const iso = new Date('2025-12-15T00:00:00.000Z').toISOString();
    // Local-time formatter; we just assert the year/month/day skeleton.
    const formatted = formatRelativeTime(iso, now);
    expect(formatted).toMatch(/^2025-12-1[45]$/);
  });

  it('handles invalid ISO input gracefully', () => {
    expect(formatRelativeTime('not-a-date', now)).toBe('not-a-date');
  });
});
