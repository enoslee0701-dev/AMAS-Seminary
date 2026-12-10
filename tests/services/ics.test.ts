import { describe, it, expect } from 'vitest';
import { buildIcs, icsEscape, icsFold, icsTime } from '../../services/ics';

/**
 * 「加到日历」的 .ics 文件（RFC 5545）。系统日历打不开就等于没做，所以按规范逐条查：
 *   CRLF 换行；时间写 UTC；文字转义；每行不超过 75 字节（中文按字节算，不切断一个字）；提前 10 分钟提醒。
 */

const unfold = (s: string) => s.replace(/\r\n /g, '');
const bytes = (s: string) => new TextEncoder().encode(s).length;

describe('ics', () => {
  it('时间写成 UTC 的 YYYYMMDDTHHMMSSZ', () => {
    expect(icsTime(Date.UTC(2026, 11, 16, 11, 30, 5))).toBe('20261216T113005Z');
  });

  it('文字转义：反斜杠、分号、逗号、换行', () => {
    expect(icsEscape('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');
  });

  it('★ 长行按 75 字节折；中文不被切断；折回来与原文一样', () => {
    const line = `SUMMARY:${'周三晚上一起祷告，为教会和宣教士守望'.repeat(4)}`;
    const folded = icsFold(line);
    for (const part of folded.split('\r\n')) expect(bytes(part)).toBeLessThanOrEqual(75);
    expect(folded).not.toContain('�');
    expect(unfold(folded)).toBe(line);
    expect(icsFold('SUMMARY:短')).toBe('SUMMARY:短');
  });

  it('★ 整个文件：CRLF、一场事件、开始/结束、提前 10 分钟提醒', () => {
    const start = Date.UTC(2026, 11, 16, 11, 30);
    const text = buildIcs({ uid: 's1@amas', title: '周三晚祷, 一起来', start, description: '到时间打开 App' }, Date.UTC(2026, 11, 10));
    expect(text.endsWith('\r\n')).toBe(true);
    expect(text.split('\r\n').every(l => !l.includes('\n'))).toBe(true);
    const lines = unfold(text).split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('UID:s1@amas');
    expect(lines).toContain('DTSTAMP:20261210T000000Z');
    expect(lines).toContain('DTSTART:20261216T113000Z');
    expect(lines).toContain('DTEND:20261216T123000Z');
    expect(lines).toContain('SUMMARY:周三晚祷\\, 一起来');
    expect(lines).toContain('TRIGGER:-PT10M');
    expect(lines.filter(l => l === 'BEGIN:VEVENT')).toHaveLength(1);
    expect(lines.at(-2)).toBe('END:VCALENDAR');
  });

  it('不要提醒时不写 VALARM；时长可改', () => {
    const text = buildIcs({ uid: 'x', title: 't', start: Date.UTC(2026, 0, 1, 0, 0), durationMin: 90, alarmMin: 0 });
    expect(text).not.toContain('VALARM');
    expect(text).toContain('DTEND:20260101T013000Z');
  });
});
