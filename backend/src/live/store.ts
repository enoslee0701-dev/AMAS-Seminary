import { createWordFilter, loadBlockedWords } from './wordFilter.js';

/**
 * 语音房 2.0 · 公屏文字、回应、提问、本场禁言（V-06）。设计文档 §6.6、§6.8、§6.9。
 *
 * ## 刻意只在内存里（原则 P4）
 * 公屏和提问只对「这一场」有意义，**不写数据库**：每房只留最近 100 条文字、100 个提问，
 * 房间里没人在线 10 分钟后整房回收（= 本场结束，禁言也随之失效）。后端重启 = 本场公屏清空。
 * 与 Stage 一样，后端目前只能单实例运行（§7.2）。
 *
 * ## 规则
 *   文字    ≤ 200 字（按字符计，不按字节）；每人每 3 秒 1 条；本人可删自己的，主持可删任何一条
 *   回应    6 种（代祷中 / 阿们 / 哈利路亚 / ❤️ / 👏 / 平安）；每人每秒 1 个；只汇总「近 1 分钟多少人」，不排榜
 *   提问    ≤ 140 字，可匿名；每人每 10 秒 1 个；「我也想问」可点可取消；主持标「已回答」；本人或主持可删
 *           **匿名提问对任何人（包括主持）都不给出提问人**
 *   禁言    主持对某人本场禁言：不能发文字、回应、提问（房主 / 同工不能被禁言，由路由层检查）
 *
 * 敏感词过滤（V-DEC4，Enos 2026-12-10：自建词表，命中就拦下并告诉发送者）：
 * `defaultTextFilter` 只拦控制字符；`contentTextFilter` 再加过滤词（live/wordFilter.ts、live/blockedWords.ts）。
 * 正式的 liveStore 用后者；拦下时回 BLOCKED_TEXT，客户端把原因告诉发送者，输入框里的字留着方便改。
 */

export const LIVE_LIMITS = {
  chatMaxChars: 200,
  chatKeep: 100,
  chatIntervalMs: 3_000,
  reactIntervalMs: 1_000,
  reactionWindowMs: 60_000,
  questionMaxChars: 140,
  questionKeep: 100,
  askIntervalMs: 10_000,
  idleGcMs: 10 * 60_000,
} as const;

export const REACTIONS = ['pray', 'amen', 'hallelujah', 'heart', 'clap', 'peace'] as const;
export type ReactionKind = typeof REACTIONS[number];

export type LiveErrorCode = 'EMPTY' | 'TOO_LONG' | 'RATE_LIMITED' | 'BANNED' | 'FORBIDDEN' | 'NOT_FOUND' | 'BAD_REQUEST' | 'BLOCKED_TEXT';

export const LIVE_ERROR_MESSAGE: Record<LiveErrorCode, string> = {
  EMPTY: '请先写点内容',
  TOO_LONG: '字数超过上限',
  RATE_LIMITED: '发得太快了，请稍等一下',
  BANNED: '你在本场已被主持禁言',
  FORBIDDEN: '只有主持或本人可以这样做',
  NOT_FOUND: '这条内容已经不在了',
  BAD_REQUEST: '请求不合法',
  BLOCKED_TEXT: '内容里有不能发送的字符或词语，请修改后再发',
};

export interface LiveActor { userId: string; isManager: boolean; name?: string | null; avatar?: string | null }

export interface ChatMessage {
  id: string;
  userId: string;
  /** 发送时从在线名单取的名字；取不到为 null，客户端写「弟兄姊妹」。 */
  name: string | null;
  avatar: string | null;
  text: string;
  at: number;
}

interface Question {
  id: string;
  authorId: string;
  anonymous: boolean;
  name: string | null;
  text: string;
  at: number;
  voters: Set<string>;
  answered: boolean;
}

export interface QuestionView {
  id: string;
  text: string;
  anonymous: boolean;
  /** 匿名时两者都是 null——对主持也一样。 */
  userId: string | null;
  name: string | null;
  votes: number;
  votedByMe: boolean;
  answered: boolean;
  mine: boolean;
  at: number;
}

export interface ReactionSummary {
  /** 近 1 分钟回应过的人数（去重）。 */
  people: number;
  /** 近 1 分钟每种回应的人数（去重）。 */
  byKind: Partial<Record<ReactionKind, number>>;
}

export type LiveEvent =
  | { type: 'chat'; message: ChatMessage }
  | { type: 'chat_deleted'; id: string }
  | { type: 'react'; kind: ReactionKind; userId: string; at: number }
  | { type: 'questions' }
  | { type: 'banned'; userId: string; banned: boolean };

export type LiveResult<T> = { ok: true; value: T } | { ok: false; code: LiveErrorCode; message: string };

/** 返回 false 表示拦下。默认实现只拦控制字符。 */
export type TextFilter = (text: string) => boolean;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/;
export const defaultTextFilter: TextFilter = text => !CONTROL.test(text);
const passesWords = createWordFilter(loadBlockedWords());
/** 控制字符 + 过滤词。公屏、提问、大厅标题和公告都用它。 */
export const contentTextFilter: TextFilter = text => defaultTextFilter(text) && passesWords(text);

interface RoomLive {
  chat: ChatMessage[];
  questions: Question[];
  reactions: { userId: string; kind: ReactionKind; at: number }[];
  banned: Set<string>;
  lastChat: Map<string, number>;
  lastReact: Map<string, number>;
  lastAsk: Map<string, number>;
  lastActivity: number;
  /** 最后一次发现房里有人在线的时间。 */
  lastOnline: number;
}

export type LiveListener = (e: LiveEvent) => void;
/** 房里此刻在线几人；null = 查不到（此时不回收）。 */
export type OnlineCount = (roomId: string) => Promise<number | null>;

const fail = <T>(code: LiveErrorCode): LiveResult<T> => ({ ok: false, code, message: LIVE_ERROR_MESSAGE[code] });
const ok = <T>(value: T): LiveResult<T> => ({ ok: true, value });
const chars = (s: string) => [...s].length;
/** 去掉首尾空白，内部连续空白（含换行）压成一个空格——公屏是单行的。 */
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

export class LiveStore {
  private readonly rooms = new Map<string, RoomLive>();
  private readonly listeners = new Map<string, Set<LiveListener>>();
  private seq = 0;

  constructor(
    private readonly clock: () => number = Date.now,
    private readonly filter: TextFilter = defaultTextFilter,
  ) {}

  private room(roomId: string): RoomLive {
    let r = this.rooms.get(roomId);
    if (!r) {
      const now = this.clock();
      r = {
        chat: [], questions: [], reactions: [], banned: new Set(),
        lastChat: new Map(), lastReact: new Map(), lastAsk: new Map(), lastActivity: now, lastOnline: now,
      };
      this.rooms.set(roomId, r);
    }
    return r;
  }

  private id(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.clock().toString(36)}_${this.seq.toString(36)}`;
  }

  private emit(roomId: string, e: LiveEvent): void {
    for (const fn of this.listeners.get(roomId) ?? []) {
      try { fn(e); } catch (err) { console.error('[live] listener failed:', (err as Error).message); }
    }
  }

  private checkText(raw: unknown, max: number): LiveResult<string> {
    if (typeof raw !== 'string') return fail('BAD_REQUEST');
    if (!this.filter(raw)) return fail('BLOCKED_TEXT');
    const text = clean(raw);
    if (!text) return fail('EMPTY');
    if (chars(text) > max) return fail('TOO_LONG');
    return ok(text);
  }

  isBanned(roomId: string, userId: string): boolean {
    return Boolean(this.rooms.get(roomId)?.banned.has(userId));
  }

  chat(roomId: string, actor: LiveActor, rawText: unknown): LiveResult<ChatMessage> {
    const r = this.room(roomId);
    if (r.banned.has(actor.userId)) return fail('BANNED');
    const t = this.checkText(rawText, LIVE_LIMITS.chatMaxChars);
    if (!t.ok) return t;
    const now = this.clock();
    const last = r.lastChat.get(actor.userId);
    if (last !== undefined && now - last < LIVE_LIMITS.chatIntervalMs) return fail('RATE_LIMITED');
    r.lastChat.set(actor.userId, now);
    const message: ChatMessage = {
      id: this.id('m'), userId: actor.userId, name: actor.name ?? null, avatar: actor.avatar ?? null, text: t.value, at: now,
    };
    r.chat.push(message);
    if (r.chat.length > LIVE_LIMITS.chatKeep) r.chat.splice(0, r.chat.length - LIVE_LIMITS.chatKeep);
    r.lastActivity = now;
    this.emit(roomId, { type: 'chat', message });
    return ok(message);
  }

  deleteChat(roomId: string, actor: LiveActor, id: string): LiveResult<true> {
    const r = this.rooms.get(roomId);
    const i = r ? r.chat.findIndex(m => m.id === id) : -1;
    if (!r || i < 0) return fail('NOT_FOUND');
    if (!actor.isManager && r.chat[i]!.userId !== actor.userId) return fail('FORBIDDEN');
    r.chat.splice(i, 1);
    this.emit(roomId, { type: 'chat_deleted', id });
    return ok(true);
  }

  react(roomId: string, userId: string, kind: unknown): LiveResult<ReactionSummary> {
    if (!REACTIONS.includes(kind as ReactionKind)) return fail('BAD_REQUEST');
    const r = this.room(roomId);
    if (r.banned.has(userId)) return fail('BANNED');
    const now = this.clock();
    const last = r.lastReact.get(userId);
    if (last !== undefined && now - last < LIVE_LIMITS.reactIntervalMs) return fail('RATE_LIMITED');
    r.lastReact.set(userId, now);
    r.reactions.push({ userId, kind: kind as ReactionKind, at: now });
    this.pruneReactions(r, now);
    r.lastActivity = now;
    this.emit(roomId, { type: 'react', kind: kind as ReactionKind, userId, at: now });
    return ok(this.summary(r, now));
  }

  private pruneReactions(r: RoomLive, now: number): void {
    const cutoff = now - LIVE_LIMITS.reactionWindowMs;
    while (r.reactions.length && r.reactions[0]!.at <= cutoff) r.reactions.shift();
  }

  private summary(r: RoomLive, now: number): ReactionSummary {
    this.pruneReactions(r, now);
    const all = new Set<string>();
    const byKind: Partial<Record<ReactionKind, Set<string>>> = {};
    for (const x of r.reactions) {
      all.add(x.userId);
      (byKind[x.kind] ??= new Set()).add(x.userId);
    }
    return {
      people: all.size,
      byKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, v!.size])) as ReactionSummary['byKind'],
    };
  }

  ask(roomId: string, actor: LiveActor, rawText: unknown, anonymous: boolean): LiveResult<QuestionView> {
    const r = this.room(roomId);
    if (r.banned.has(actor.userId)) return fail('BANNED');
    const t = this.checkText(rawText, LIVE_LIMITS.questionMaxChars);
    if (!t.ok) return t;
    const now = this.clock();
    const last = r.lastAsk.get(actor.userId);
    if (last !== undefined && now - last < LIVE_LIMITS.askIntervalMs) return fail('RATE_LIMITED');
    r.lastAsk.set(actor.userId, now);
    const q: Question = {
      id: this.id('q'), authorId: actor.userId, anonymous, name: anonymous ? null : actor.name ?? null,
      text: t.value, at: now, voters: new Set(), answered: false,
    };
    r.questions.push(q);
    if (r.questions.length > LIVE_LIMITS.questionKeep) r.questions.splice(0, r.questions.length - LIVE_LIMITS.questionKeep);
    r.lastActivity = now;
    this.emit(roomId, { type: 'questions' });
    return ok(this.questionView(q, actor.userId));
  }

  /** 「我也想问」：on=true 加一票，false 取消。自己的问题不能投。 */
  upvote(roomId: string, userId: string, qid: string, on: boolean): LiveResult<QuestionView> {
    const q = this.rooms.get(roomId)?.questions.find(x => x.id === qid);
    if (!q) return fail('NOT_FOUND');
    if (q.authorId === userId) return fail('BAD_REQUEST');
    if (this.isBanned(roomId, userId)) return fail('BANNED');
    const had = q.voters.has(userId);
    if (on && !had) q.voters.add(userId);
    if (!on && had) q.voters.delete(userId);
    if (on !== had) this.emit(roomId, { type: 'questions' });
    return ok(this.questionView(q, userId));
  }

  markAnswered(roomId: string, actor: LiveActor, qid: string, answered: boolean): LiveResult<QuestionView> {
    if (!actor.isManager) return fail('FORBIDDEN');
    const q = this.rooms.get(roomId)?.questions.find(x => x.id === qid);
    if (!q) return fail('NOT_FOUND');
    if (q.answered !== answered) {
      q.answered = answered;
      this.emit(roomId, { type: 'questions' });
    }
    return ok(this.questionView(q, actor.userId));
  }

  deleteQuestion(roomId: string, actor: LiveActor, qid: string): LiveResult<true> {
    const r = this.rooms.get(roomId);
    const i = r ? r.questions.findIndex(x => x.id === qid) : -1;
    if (!r || i < 0) return fail('NOT_FOUND');
    if (!actor.isManager && r.questions[i]!.authorId !== actor.userId) return fail('FORBIDDEN');
    r.questions.splice(i, 1);
    this.emit(roomId, { type: 'questions' });
    return ok(true);
  }

  /** 本场禁言 / 解除。对象是否可被禁言（不能是房主 / 同工）由路由层判断。 */
  setBanned(roomId: string, actor: LiveActor, target: string, banned: boolean): LiveResult<true> {
    if (!actor.isManager) return fail('FORBIDDEN');
    if (target === actor.userId) return fail('BAD_REQUEST');
    const r = this.room(roomId);
    const had = r.banned.has(target);
    if (banned && !had) r.banned.add(target);
    if (!banned && had) r.banned.delete(target);
    if (banned !== had) this.emit(roomId, { type: 'banned', userId: target, banned });
    return ok(true);
  }

  private questionView(q: Question, viewer: string): QuestionView {
    return {
      id: q.id, text: q.text, anonymous: q.anonymous,
      userId: q.anonymous ? null : q.authorId,
      name: q.anonymous ? null : q.name,
      votes: q.voters.size, votedByMe: q.voters.has(viewer), answered: q.answered,
      mine: q.authorId === viewer, at: q.at,
    };
  }

  /** 进房 / 重连时的全量：最近的文字、提问（未回答在前，票多在前）、近 1 分钟回应、我是否被禁言。 */
  recent(roomId: string, viewer: LiveActor) {
    const r = this.rooms.get(roomId);
    const now = this.clock();
    if (!r) {
      return { chat: [] as ChatMessage[], questions: [] as QuestionView[], reactions: { people: 0, byKind: {} } as ReactionSummary,
        me: { banned: false, isManager: viewer.isManager }, banned: [] as string[], serverNow: now };
    }
    const questions = r.questions
      .map(q => this.questionView(q, viewer.userId))
      .sort((a, b) => Number(a.answered) - Number(b.answered) || b.votes - a.votes || a.at - b.at);
    return {
      chat: [...r.chat],
      questions,
      reactions: this.summary(r, now),
      me: { banned: r.banned.has(viewer.userId), isManager: viewer.isManager },
      // 禁言名单只给主持（用来在公屏上显示「解除禁言」）
      banned: viewer.isManager ? [...r.banned] : [],
      serverNow: now,
    };
  }

  subscribe(roomId: string, fn: LiveListener): () => void {
    let set = this.listeners.get(roomId);
    if (!set) { set = new Set(); this.listeners.set(roomId, set); }
    set.add(fn);
    const mine = set;
    return () => {
      mine.delete(fn);
      if (mine.size === 0 && this.listeners.get(roomId) === mine) this.listeners.delete(roomId);
    };
  }

  /** 房里没人在线满 10 分钟 → 本场结束，整房回收（含禁言）。查不到在线人数时不回收。 */
  async sweepAll(onlineCount: OnlineCount): Promise<void> {
    for (const roomId of [...this.rooms.keys()]) {
      const r = this.rooms.get(roomId);
      if (!r) continue;
      let n: number | null = null;
      try { n = await onlineCount(roomId); } catch { n = null; }
      const now = this.clock();
      if (n === null) continue;
      if (n > 0) { r.lastOnline = now; continue; }
      if (now - r.lastOnline >= LIVE_LIMITS.idleGcMs && now - r.lastActivity >= LIVE_LIMITS.idleGcMs) {
        this.rooms.delete(roomId);
      }
    }
  }

  /** 只给测试用。 */
  has(roomId: string): boolean { return this.rooms.has(roomId); }
  reset(): void { this.rooms.clear(); this.listeners.clear(); }
}

export const liveStore = new LiveStore(Date.now, contentTextFilter);
