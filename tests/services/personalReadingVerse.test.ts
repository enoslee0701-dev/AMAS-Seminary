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

/* 界面那几条（选节 / 恢复 / 换章换房清空 / 选节不发布 / 读屏读得到正文）
   一律在**真的 VoiceRoomOverlay** 上验，见
   tests/components/VoiceRoom/personalReadingPosition.test.tsx。
   这里不再放 toContain 式的接线断言 —— 那种断言既证明不了行为，
   还会在措辞一改就假红（本轮就被它咬过一次）。 */
