/**
 * 语音房 2.0 · 房间看板（V-09 起）。设计文档 §5.2、§5.3，后续 §5.5–5.9 复用。
 *
 * 「全房同步看同一处」的东西都放这里，只在内存（与 Stage 一样只对这一场有意义，不写数据库）：
 *
 *   slides    一组按顺序翻的内容 + 当前第几项。variant 决定界面：
 *               lyrics 歌词（敬拜）· outline 讲道提纲 · topics 话题卡 · study 查经问题卡 · steps 灵修步骤
 *   rotation  轮流读经：书卷 / 章 / 节数 / 每人几节 / 读的人（顺序）/ 读到第几段
 *   memory    背经接龙（V-14）：书卷 / 章 / 第几节到第几节 / 背的人（顺序，每人一节轮转）/ 背到第几节。
 *             **不存经文**：每台设备用自己离线的和合本显示，背过的节才显示全文。
 *
 * 另有一张与看板并存的「本场歌单」（V-16，敬拜室）：歌名列表 + 正在唱第几首。换歌词不影响歌单。
 * 以及「读经计划」（V-17，读经室）：今天读哪几章 + 现在读到第几项。轮流读经 / 背经接龙不影响计划。
 *
 * 谁能改：主持（房主 / 同工）。例外：轮流读经里**正在读的那个人**可以点「读完了」。
 * 背经接龙只有主持能点「对」（next）——背得对不对由主持判断。
 * 每次变化 revision + 1，经房间事件流发 `board` 通知（只带 revision），客户端回 GET 拿全量。
 * 房里没人在线满 10 分钟整房回收。
 */

export const BOARD_LIMITS = {
  titleMax: 40,
  itemsMax: 60,
  itemMax: 600,
  totalMax: 12_000,
  bookMax: 20,
  chapterMax: 150,
  verseMax: 176,
  perPersonMax: 30,
  readersMax: 9,
  /** 背经接龙一次最多几节。 */
  memoryMax: 30,
  /** 本场歌单最多几首、歌名多长。 */
  setlistMax: 30,
  songTitleMax: 40,
  /** 读经计划最多几章。 */
  planMax: 20,
  idMax: 64,
  idleGcMs: 10 * 60_000,
} as const;

export const SLIDE_VARIANTS = ['lyrics', 'outline', 'topics', 'study', 'steps'] as const;
export type SlideVariant = typeof SLIDE_VARIANTS[number];

export interface SlidesBoard {
  kind: 'slides';
  variant: SlideVariant;
  title: string;
  items: string[];
  /** 灵修步骤每步的秒数（与 items 一一对应）；其它 variant 为空数组。 */
  seconds: number[];
  current: number;
}

export interface RotationBoard {
  kind: 'rotation';
  book: string;
  chapter: number;
  verseCount: number;
  perPerson: number;
  readers: string[];
  /** 读到第几段（0 起）；= 段数 表示读完了。 */
  current: number;
}

export interface MemoryBoard {
  kind: 'memory';
  book: string;
  chapter: number;
  from: number;
  to: number;
  readers: string[];
  /** 正在背第几节（0 起，相对 from）；= 节数 表示背完了。 */
  current: number;
}

export type Board = SlidesBoard | RotationBoard | MemoryBoard;

/** 背经接龙：第 i 节（0 起）由谁背——背的人按顺序每人一节轮转。 */
export function memoryReciter(b: Pick<MemoryBoard, 'readers'>, i: number): string | null {
  return b.readers.length ? b.readers[i % b.readers.length]! : null;
}

/** 本场歌单。current = -1 表示还没开始唱。 */
export interface Setlist { songs: string[]; current: number }

/** 读经计划。current = -1 表示还没开始。 */
export interface ReadingPlan { items: { book: string; chapter: number }[]; current: number }

export interface BoardState {
  roomId: string; revision: number; board: Board | null;
  setlist?: Setlist | null;
  plan?: ReadingPlan | null;
}

export interface BoardActor { userId: string; isManager: boolean }

export type BoardCommand =
  | { type: 'set'; board: unknown }
  | { type: 'goto'; index: number }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'done' }
  | { type: 'clear' }
  | { type: 'setlist_set'; songs: unknown }
  | { type: 'setlist_goto'; index: number }
  | { type: 'setlist_clear' }
  | { type: 'plan_set'; items: unknown }
  | { type: 'plan_goto'; index: number }
  | { type: 'plan_clear' };

export type BoardErrorCode = 'FORBIDDEN' | 'BAD_REQUEST' | 'NOT_FOUND' | 'CONFLICT';
export const BOARD_ERROR_MESSAGE: Record<BoardErrorCode, string> = {
  FORBIDDEN: '这一步需要主持来操作',
  BAD_REQUEST: '内容不合法',
  NOT_FOUND: '现在没有在用的看板',
  CONFLICT: '看板刚有变化，已为你刷新，请再试一次',
};

export type BoardResult = { ok: true; state: BoardState; changed: boolean } | { ok: false; code: BoardErrorCode; message: string };

/** 一段：第 k 段由谁读、读哪几节。 */
export interface Segment { index: number; userId: string; from: number; to: number }

/** 轮流读经的分段：每人 perPerson 节，按读的人顺序轮转，直到本章读完。 */
export function rotationSegments(b: Pick<RotationBoard, 'verseCount' | 'perPerson' | 'readers'>): Segment[] {
  const out: Segment[] = [];
  if (!b.readers.length || b.perPerson < 1) return out;
  for (let from = 1, k = 0; from <= b.verseCount; from += b.perPerson, k++) {
    out.push({ index: k, userId: b.readers[k % b.readers.length]!, from, to: Math.min(from + b.perPerson - 1, b.verseCount) });
  }
  return out;
}

const fail = (code: BoardErrorCode, message?: string): BoardResult =>
  ({ ok: false, code, message: message ?? BOARD_ERROR_MESSAGE[code] });
const int = (v: unknown, min: number, max: number): number | null =>
  (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null);
const str = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t && [...t].length <= max ? t : null;
};
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/;

/** 严格解析客户端送来的看板；不认识的字段丢弃，任何不对返回 null。 */
export function parseBoard(raw: unknown): Board | null {
  const b = (raw ?? {}) as Record<string, unknown>;
  if (b.kind === 'slides') {
    if (!SLIDE_VARIANTS.includes(b.variant as SlideVariant)) return null;
    const title = typeof b.title === 'string' ? b.title.trim() : '';
    if ([...title].length > BOARD_LIMITS.titleMax || CONTROL.test(title)) return null;
    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > BOARD_LIMITS.itemsMax) return null;
    const items: string[] = [];
    let total = 0;
    for (const it of b.items) {
      // 歌词 / 提纲每项可以多行：保留换行，去掉首尾空白
      if (typeof it !== 'string' || CONTROL.test(it)) return null;
      const t = it.replace(/\r\n?/g, '\n').trim();
      if (!t || [...t].length > BOARD_LIMITS.itemMax) return null;
      total += [...t].length;
      items.push(t);
    }
    if (total > BOARD_LIMITS.totalMax) return null;
    let seconds: number[] = [];
    if (b.variant === 'steps') {
      if (!Array.isArray(b.seconds) || b.seconds.length !== items.length) return null;
      seconds = [];
      for (const s of b.seconds) {
        const n = int(s, 0, 3600);
        if (n === null) return null;
        seconds.push(n);
      }
    }
    return { kind: 'slides', variant: b.variant as SlideVariant, title, items, seconds, current: 0 };
  }
  if (b.kind === 'memory') {
    const book = str(b.book, BOARD_LIMITS.bookMax);
    const chapter = int(b.chapter, 1, BOARD_LIMITS.chapterMax);
    const from = int(b.from, 1, BOARD_LIMITS.verseMax);
    const to = int(b.to, 1, BOARD_LIMITS.verseMax);
    if (!book || CONTROL.test(book) || chapter === null || from === null || to === null) return null;
    if (to < from || to - from + 1 > BOARD_LIMITS.memoryMax) return null;
    const readers = parseReaders(b.readers);
    return readers ? { kind: 'memory', book, chapter, from, to, readers, current: 0 } : null;
  }
  if (b.kind === 'rotation') {
    const book = str(b.book, BOARD_LIMITS.bookMax);
    const chapter = int(b.chapter, 1, BOARD_LIMITS.chapterMax);
    const verseCount = int(b.verseCount, 1, BOARD_LIMITS.verseMax);
    const perPerson = int(b.perPerson, 1, BOARD_LIMITS.perPersonMax);
    if (!book || CONTROL.test(book) || chapter === null || verseCount === null || perPerson === null) return null;
    const readers = parseReaders(b.readers);
    return readers ? { kind: 'rotation', book, chapter, verseCount, perPerson, readers, current: 0 } : null;
  }
  return null;
}

/** 读 / 背的人：1–9 个、不重复的内部 id。 */
function parseReaders(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > BOARD_LIMITS.readersMax) return null;
  const readers: string[] = [];
  for (const r of raw) {
    const id = str(r, BOARD_LIMITS.idMax);
    if (!id || readers.includes(id)) return null;
    readers.push(id);
  }
  return readers;
}

function lastIndex(b: Board): number {
  if (b.kind === 'slides') return b.items.length - 1;
  if (b.kind === 'memory') return b.to - b.from + 1;          // = 节数 表示背完
  return rotationSegments(b).length;                           // rotation：= 段数 表示读完
}

/** 歌名列表：1–30 首，每首 1–40 字，不许控制字符。 */
export function parseSongs(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > BOARD_LIMITS.setlistMax) return null;
  const out: string[] = [];
  for (const r of raw) {
    const t = str(r, BOARD_LIMITS.songTitleMax);
    if (!t || CONTROL.test(t)) return null;
    out.push(t);
  }
  return out;
}

/** 读经计划：1–20 章，每项 { book ≤20 字, chapter 1–150 }。 */
export function parsePlan(raw: unknown): ReadingPlan['items'] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > BOARD_LIMITS.planMax) return null;
  const out: ReadingPlan['items'] = [];
  for (const r of raw) {
    const o = (r ?? {}) as Record<string, unknown>;
    const book = str(o.book, BOARD_LIMITS.bookMax);
    const chapter = int(o.chapter, 1, BOARD_LIMITS.chapterMax);
    if (!book || CONTROL.test(book) || chapter === null) return null;
    out.push({ book, chapter });
  }
  return out;
}

export function applyBoard(state: BoardState, actor: BoardActor, cmd: BoardCommand, opts: { expectedRevision?: number } = {}): BoardResult {
  if (opts.expectedRevision !== undefined && opts.expectedRevision !== state.revision) return fail('CONFLICT');
  const b = state.board;
  const next = (board: Board | null): BoardResult => ({ ok: true, state: { ...state, revision: state.revision + 1, board }, changed: true });
  const withSetlist = (setlist: Setlist | null): BoardResult => ({ ok: true, state: { ...state, revision: state.revision + 1, setlist }, changed: true });
  const same: BoardResult = { ok: true, state, changed: false };
  const sl = state.setlist ?? null;
  const plan = state.plan ?? null;
  const withPlan = (p: ReadingPlan | null): BoardResult => ({ ok: true, state: { ...state, revision: state.revision + 1, plan: p }, changed: true });

  switch (cmd.type) {
    case 'plan_set': {
      if (!actor.isManager) return fail('FORBIDDEN');
      const items = parsePlan(cmd.items);
      if (!items) return fail('BAD_REQUEST');
      // 改计划后，正在读的那一章如果还在，跟着它走
      const cur = plan && plan.current >= 0 ? plan.items[plan.current] : undefined;
      const current = cur ? items.findIndex(x => x.book === cur.book && x.chapter === cur.chapter) : -1;
      return withPlan({ items, current });
    }
    case 'plan_goto': {
      if (!actor.isManager) return fail('FORBIDDEN');
      if (!plan) return fail('NOT_FOUND', '还没有读经计划');
      if (!Number.isInteger(cmd.index) || cmd.index < -1 || cmd.index >= plan.items.length) return fail('BAD_REQUEST');
      return cmd.index === plan.current ? same : withPlan({ ...plan, current: cmd.index });
    }
    case 'plan_clear':
      if (!actor.isManager) return fail('FORBIDDEN');
      return plan ? withPlan(null) : same;
    case 'setlist_set': {
      if (!actor.isManager) return fail('FORBIDDEN');
      const songs = parseSongs(cmd.songs);
      if (!songs) return fail('BAD_REQUEST');
      // 重排 / 增删后，正在唱的那首如果还在，跟着它走；不在了就回到「还没开始」
      const playing = sl && sl.current >= 0 ? sl.songs[sl.current] : undefined;
      const current = playing === undefined ? -1 : songs.indexOf(playing);
      return withSetlist({ songs, current });
    }
    case 'setlist_goto': {
      if (!actor.isManager) return fail('FORBIDDEN');
      if (!sl) return fail('NOT_FOUND', '还没有歌单');
      if (!Number.isInteger(cmd.index) || cmd.index < -1 || cmd.index >= sl.songs.length) return fail('BAD_REQUEST');
      return cmd.index === sl.current ? same : withSetlist({ ...sl, current: cmd.index });
    }
    case 'setlist_clear':
      if (!actor.isManager) return fail('FORBIDDEN');
      return sl ? withSetlist(null) : same;
    case 'set': {
      if (!actor.isManager) return fail('FORBIDDEN');
      const parsed = parseBoard(cmd.board);
      return parsed ? next(parsed) : fail('BAD_REQUEST');
    }
    case 'clear':
      if (!actor.isManager) return fail('FORBIDDEN');
      return b ? next(null) : same;
    case 'goto': case 'next': case 'prev': {
      if (!actor.isManager) return fail('FORBIDDEN');
      if (!b) return fail('NOT_FOUND');
      const max = lastIndex(b);
      const to = cmd.type === 'goto' ? cmd.index : cmd.type === 'next' ? b.current + 1 : b.current - 1;
      if (!Number.isInteger(to) || to < 0 || to > max) return cmd.type === 'goto' ? fail('BAD_REQUEST') : same;
      return to === b.current ? same : next({ ...b, current: to });
    }
    case 'done': {
      // 轮流读经：正在读的人（或主持）点「读完了」→ 轮到下一段
      if (b?.kind === 'memory') return fail('BAD_REQUEST', '背经接龙由主持点「对」');
      if (!b || b.kind !== 'rotation') return fail('NOT_FOUND');
      const segs = rotationSegments(b);
      const cur = segs[b.current];
      if (!cur) return same;                                   // 已经读完
      if (!actor.isManager && cur.userId !== actor.userId) return fail('FORBIDDEN', '还没轮到你读');
      return next({ ...b, current: b.current + 1 });
    }
    default:
      return fail('BAD_REQUEST');
  }
}

export type BoardListener = (s: BoardState) => void;
export type OnlineCount = (roomId: string) => Promise<number | null>;

export class BoardStore {
  private readonly rooms = new Map<string, BoardState & { lastOnline: number }>();
  private readonly listeners = new Map<string, Set<BoardListener>>();

  constructor(private readonly clock: () => number = Date.now) {}

  get(roomId: string): BoardState {
    const r = this.rooms.get(roomId);
    if (!r) return { roomId, revision: 0, board: null };
    return {
      roomId, revision: r.revision, board: r.board,
      ...(r.setlist ? { setlist: r.setlist } : {}),
      ...(r.plan ? { plan: r.plan } : {}),
    };
  }

  apply(roomId: string, actor: BoardActor, cmd: BoardCommand, opts: { expectedRevision?: number } = {}): BoardResult {
    const r = applyBoard(this.get(roomId), actor, cmd, opts);
    if (r.ok && r.changed) {
      this.rooms.set(roomId, { ...r.state, lastOnline: this.rooms.get(roomId)?.lastOnline ?? this.clock() });
      for (const fn of this.listeners.get(roomId) ?? []) {
        try { fn(r.state); } catch (e) { console.error('[board] listener failed:', (e as Error).message); }
      }
    }
    return r;
  }

  subscribe(roomId: string, fn: BoardListener): () => void {
    let set = this.listeners.get(roomId);
    if (!set) { set = new Set(); this.listeners.set(roomId, set); }
    set.add(fn);
    const mine = set;
    return () => {
      mine.delete(fn);
      if (mine.size === 0 && this.listeners.get(roomId) === mine) this.listeners.delete(roomId);
    };
  }

  /** 房里没人在线满 10 分钟整房回收；查不到在线人数时不回收。 */
  async sweepAll(onlineCount: OnlineCount): Promise<void> {
    for (const roomId of [...this.rooms.keys()]) {
      let n: number | null = null;
      try { n = await onlineCount(roomId); } catch { n = null; }
      const r = this.rooms.get(roomId);
      if (!r || n === null) continue;
      const now = this.clock();
      if (n > 0) r.lastOnline = now;
      else if (now - r.lastOnline >= BOARD_LIMITS.idleGcMs) this.rooms.delete(roomId);
    }
  }

  has(roomId: string): boolean { return this.rooms.has(roomId); }
  reset(): void { this.rooms.clear(); this.listeners.clear(); }
}

export const boardStore = new BoardStore();
