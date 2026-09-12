import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import {
  readPersonalReadingPosition, writePersonalReadingPosition, personalReadingKey,
} from '../../services/personalReadingPosition';

/**
 * 按**节**定位：个人位置也要记得住这一节。
 *
 * 原需求（docs/project-memory/CURRENT_STATE.md「当前未实现」）里写着：
 * 「按节定位的 UI（后端已支持 verse，阅读器无入口）」。
 * 后端与 roomReadingService 一路都支持 verse（`publishReadingPosition(..., {verse})`、
 * `formatLocation` 会渲染成「约翰福音 3:16」），可**个人位置只存 book/chapter**，
 * 界面也没有选节的入口 —— 退出再进来只能回到整章开头。
 *
 * 这一层先把「记得住哪一节」补上，并保证旧记录（没有 verse）照常能用。
 */

beforeEach(() => { localStorage.clear(); setScopedIdentity('userA'); });
afterEach(() => { localStorage.clear(); setScopedIdentity(null); });

describe('个人阅读位置带上 verse', () => {
  it('★ 存了第几节，读回来还是第几节', () => {
    expect(writePersonalReadingPosition('bible_reading', { book: '约翰福音', chapter: 3, verse: 16 })).toBe(true);
    expect(readPersonalReadingPosition('bible_reading')).toEqual({ book: '约翰福音', chapter: 3, verse: 16 });
  });

  it('★ 不给 verse 就是整章（旧行为不变）', () => {
    writePersonalReadingPosition('bible_reading', { book: '罗马书', chapter: 8 });
    expect(readPersonalReadingPosition('bible_reading')).toEqual({ book: '罗马书', chapter: 8 });
  });

  it('★ 旧记录（只有 book/chapter）照常读得出来，不当成坏数据', () => {
    localStorage.setItem(
      `${personalReadingKey('bible_reading')}:user:userA`,
      JSON.stringify({ book: '诗篇', chapter: 23 }),
    );
    expect(readPersonalReadingPosition('bible_reading')).toEqual({ book: '诗篇', chapter: 23 });
  });

  it('★ verse 形状不对（0 / 负数 / 非数字）就当没有这一节，章还留着', () => {
    for (const bad of [0, -3, '16', null]) {
      localStorage.setItem(
        `${personalReadingKey('bible_reading')}:user:userA`,
        JSON.stringify({ book: '诗篇', chapter: 23, verse: bad }),
      );
      expect(readPersonalReadingPosition('bible_reading')).toEqual({ book: '诗篇', chapter: 23 });
    }
  });

  it('★ 章本身坏掉仍然整条不认（原规矩不变）', () => {
    localStorage.setItem(
      `${personalReadingKey('bible_reading')}:user:userA`,
      JSON.stringify({ book: '诗篇', chapter: '二十三', verse: 1 }),
    );
    expect(readPersonalReadingPosition('bible_reading')).toBeNull();
  });
});

describe('阅读器入口接线（按节定位）', () => {
  /* 行为在服务层已逐条验过；这里只钉住 UI 那三处调用点确实接上了。 */
  it('★ 经文行可点选节、发布带 verse、选节落盘不发布', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/VoiceRoom/VoiceRoomOverlay.tsx', 'utf8');
    expect(src, '经文行要能点（键盘/读屏也进得来）').toContain('aria-label={`第 ${num} 节`}');
    expect(src, '带读时把选中的节带上').toContain('reading.publish(book, chapter, verse)');
    const selectFn = src.slice(src.indexOf('const selectVerse ='), src.indexOf('主持人显式发布房间共同阅读位置'));
    expect(selectFn, '选节只落盘，不发布').toContain('writePersonalReadingPosition');
    expect(selectFn).not.toContain('reading.publish');
  });
});
