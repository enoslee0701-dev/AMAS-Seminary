/**
 * 读经室：**我自己**读到哪了。按身份 + 房间存在本机。
 *
 * ## 和房间共同阅读位置是两回事
 *
 * ```
 * 房间共同阅读位置   room_reading_state，服务器唯一真相源，只有主持人能发布
 * 我自己的阅读位置   只存在这台设备的这个浏览器里，谁也看不见，也不发布给任何人
 * ```
 *
 * 这一层**只读写本机**：没有端点、没有请求、没有授权、没有后端表。
 * 恢复我的位置不会、也不能改变房间共同位置（ARCHITECTURE_RULES §2 / §6）。
 *
 * ## 缺口（OPEN_ISSUES #4）
 *
 * `VoiceRoomOverlay` 里 `currentBibleChapter` 是 `useState(INITIAL_BIBLE_DATA[0])`，
 * 全仓没有任何个人位置的持久化。退出读经室再进来，永远回到创世记 1 ——
 * 哪怕上一秒还在诗篇 119。实测见
 * `tests/components/VoiceRoom/personalReadingPosition.test.tsx`（修前 7 条红）。
 *
 * ## 规矩（复用 scopedLocalStore，不再写第二套）
 *
 * ```
 * 按身份分桶     没有身份既不读也不写 —— 不读别人的，也不把自己的算到别人头上
 * 写后读回核对   写不成如实返回 false，由界面说一句，不谎称保存成功
 * 归属绑定       取经文要等网络，这段时间足够换一个人登录；发起时记下身份，
 *                写的时候带着它，身份变了就放弃这次保存
 * 坏数据不认领   形状不对就当没有；**不删原字节**，也不改写它
 * ```
 */

import { readScoped, writeScoped } from './scopedLocalStore';

export interface PersonalReadingPosition {
  book: string;
  chapter: number;
  /**
   * 读到第几节。没有就是「整章开头」——**旧记录不带这个字段，照常有效**。
   *
   * 后端与 roomReadingService 一路早就支持 verse（`publishReadingPosition(..., {verse})`、
   * `formatLocation` 会渲染成「约翰福音 3:16」），个人位置这边一直只存到章，
   * 于是退出再进来只能回到整章开头 —— 原需求
   * （docs/project-memory/CURRENT_STATE.md「当前未实现」）记的就是这条。
   */
  verse?: number;
}

/** 每间房一个键，再由 scopedLocalStore 按身份分一层。 */
export const personalReadingKey = (roomId: string): string => `amas_reading_position_${roomId}`;

/**
 * 读我在这间房的位置。没有 / 读不出 / 形状不对一律返回 null。
 *
 * 形状校验不是多余的：本机字节谁都可能写坏（旧版本、写一半被打断、
 * 别的标签页、用户自己改）。拿一个 `{book: 12}` 去加载经文，
 * 轻则取不到，重则把阅读器打白 —— 上一轮公告缓存就是这么崩的。
 * **读不出就当没有，不猜、不补、不删。**
 */
export function readPersonalReadingPosition(roomId: string): PersonalReadingPosition | null {
  let raw: string | null = null;
  try {
    raw = readScoped(personalReadingKey(roomId));
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const o = parsed as Record<string, unknown>;
    if (typeof o.book !== 'string' || o.book === '') return null;
    if (typeof o.chapter !== 'number' || !Number.isInteger(o.chapter) || o.chapter < 1) return null;
    /* verse 是**可选**的：没有、或形状不对，都只是「没有这一节」，
       章仍然有效 —— 不能因为一个坏的节号把整条位置作废。 */
    const verseOk = typeof o.verse === 'number' && Number.isInteger(o.verse) && o.verse >= 1;
    return verseOk
      ? { book: o.book, chapter: o.chapter, verse: o.verse as number }
      : { book: o.book, chapter: o.chapter };
  } catch {
    return null;   // 存坏了就当没有；原字节留在那儿不动
  }
}

/**
 * 记下我在这间房读到哪。
 *
 * `owner` 给异步调用方用：取经文要等网络，发起时把 `getScopedIdentity()`
 * 记下来带进来，身份已经变了就放弃这次保存 —— 宁可丢一次，
 * 也不能把甲的位置写进乙。
 *
 * 返回是否**真的**存下了（scopedLocalStore 会写后读回逐字节核对）。
 * 没有身份时返回 false：那不是故障，是「本来就不该存」。
 */
export function writePersonalReadingPosition(
  roomId: string,
  position: PersonalReadingPosition,
  owner?: string | null,
): boolean {
  try {
    /* 只写认得的字段；verse 不合法就当没有这一节（不写进去）。 */
    const verseOk = typeof position.verse === 'number'
      && Number.isInteger(position.verse) && position.verse >= 1;
    return writeScoped(
      personalReadingKey(roomId),
      JSON.stringify(verseOk
        ? { book: position.book, chapter: position.chapter, verse: position.verse }
        : { book: position.book, chapter: position.chapter }),
      owner,
    );
  } catch {
    return false;
  }
}
