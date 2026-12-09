import { fetchAuthed } from './authService';

/**
 * 语音房 2.0 · 公屏 / 回应 / 提问 / 本场禁言（V-06）。设计文档 §6.6、§6.8、§7.7。
 * 后端只在内存里保存这一场（backend/src/live/store.ts），不写数据库。
 */

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export const REACTIONS = ['pray', 'amen', 'hallelujah', 'heart', 'clap', 'peace'] as const;
export type ReactionKind = typeof REACTIONS[number];

/** 回应的样子。文字和符号都写出来——只用表情，读屏念不清楚。 */
export const REACTION_LABEL: Record<ReactionKind, { emoji: string; text: string }> = {
  pray: { emoji: '🙏', text: '代祷中' },
  amen: { emoji: '🙌', text: '阿们' },
  hallelujah: { emoji: '🎶', text: '哈利路亚' },
  heart: { emoji: '❤️', text: '爱心' },
  clap: { emoji: '👏', text: '鼓掌' },
  peace: { emoji: '🕊️', text: '平安' },
};

export const LIVE_LIMITS = { chatMaxChars: 200, questionMaxChars: 140 } as const;

export interface ChatMessage { id: string; userId: string; name: string | null; avatar: string | null; text: string; at: number }
export interface QuestionView {
  id: string; text: string; anonymous: boolean; userId: string | null; name: string | null;
  votes: number; votedByMe: boolean; answered: boolean; mine: boolean; at: number;
}
export interface ReactionSummary { people: number; byKind: Partial<Record<ReactionKind, number>> }
export interface LiveRecent {
  chat: ChatMessage[];
  questions: QuestionView[];
  reactions: ReactionSummary;
  me: { banned: boolean; isManager: boolean };
  /** 本场被禁言的人（只有主持拿得到）。 */
  banned: string[];
  serverNow: number;
}

/** 房间事件流里的 `live` 事件（roomStream.ts）。 */
export type LiveEvent =
  | { type: 'chat'; message: ChatMessage }
  | { type: 'chat_deleted'; id: string }
  | { type: 'react'; kind: ReactionKind; userId: string; at: number }
  | { type: 'questions' }
  | { type: 'banned'; userId: string; banned: boolean };

export type LiveErrorCode =
  | 'EMPTY' | 'TOO_LONG' | 'RATE_LIMITED' | 'BANNED' | 'FORBIDDEN' | 'NOT_FOUND' | 'BAD_REQUEST' | 'BLOCKED_TEXT'
  | 'NETWORK' | 'NOT_CONFIGURED' | 'SERVER';

export const LIVE_ERROR_TEXT: Record<LiveErrorCode, string> = {
  EMPTY: '请先写点内容',
  TOO_LONG: '字数超过上限',
  RATE_LIMITED: '发得太快了，请稍等一下',
  BANNED: '你在本场已被主持禁言',
  FORBIDDEN: '只有主持或本人可以这样做',
  NOT_FOUND: '这条内容已经不在了',
  BAD_REQUEST: '操作没有成功',
  BLOCKED_TEXT: '内容里有不能发送的字符或词语，请修改后再发',
  NETWORK: '网络不太好，没有送到',
  NOT_CONFIGURED: '需要连接服务器才能发言',
  SERVER: '服务器暂时出了问题，请稍后再试',
};

export type LiveResult<T> = { ok: true; value: T } | { ok: false; code: LiveErrorCode; message: string };

const KNOWN = new Set(Object.keys(LIVE_ERROR_TEXT));
const enc = encodeURIComponent;

async function call<T>(path: string, init: RequestInit | undefined, pick: (b: Record<string, unknown>) => T | undefined): Promise<LiveResult<T>> {
  const base = apiBase();
  if (!base) return { ok: false, code: 'NOT_CONFIGURED', message: LIVE_ERROR_TEXT.NOT_CONFIGURED };
  let res: Response;
  try {
    res = await fetchAuthed(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    return { ok: false, code: 'NETWORK', message: LIVE_ERROR_TEXT.NETWORK };
  }
  let body: Record<string, unknown> | null = null;
  try { body = await res.json(); } catch { /* 非 JSON 也要给出原因 */ }
  if (res.ok && body && typeof body === 'object') {
    const v = pick(body);
    if (v !== undefined) return { ok: true, value: v };
  }
  const b = (body ?? {}) as { error?: string; message?: string };
  const code: LiveErrorCode = b.error && KNOWN.has(b.error)
    ? b.error as LiveErrorCode
    : res.status === 403 ? 'FORBIDDEN' : res.status === 429 ? 'RATE_LIMITED' : res.status >= 500 ? 'SERVER' : 'BAD_REQUEST';
  return { ok: false, code, message: b.message || LIVE_ERROR_TEXT[code] };
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const root = (roomId: string) => `/api/rooms/${enc(roomId)}/live`;

export const fetchLive = (roomId: string) =>
  call<LiveRecent>(`${root(roomId)}/recent`, undefined, b => ('chat' in b ? b as unknown as LiveRecent : undefined));

export const sendChat = (roomId: string, text: string) =>
  call<ChatMessage>(`${root(roomId)}/chat`, post({ text }), b => b.message as ChatMessage | undefined);

export const deleteChat = (roomId: string, id: string) =>
  call<true>(`${root(roomId)}/chat/${enc(id)}`, { method: 'DELETE' }, b => (b.ok ? true : undefined));

export const sendReaction = (roomId: string, kind: ReactionKind) =>
  call<ReactionSummary>(`${root(roomId)}/react`, post({ kind }), b => b.reactions as ReactionSummary | undefined);

export const askQuestion = (roomId: string, text: string, anonymous: boolean) =>
  call<QuestionView>(`${root(roomId)}/questions`, post({ text, anonymous }), b => b.question as QuestionView | undefined);

export const upvoteQuestion = (roomId: string, id: string, on: boolean) =>
  call<QuestionView>(`${root(roomId)}/questions/${enc(id)}/upvote`, post({ on }), b => b.question as QuestionView | undefined);

export const markQuestionAnswered = (roomId: string, id: string, answered: boolean) =>
  call<QuestionView>(`${root(roomId)}/questions/${enc(id)}/answered`, post({ answered }), b => b.question as QuestionView | undefined);

export const deleteQuestion = (roomId: string, id: string) =>
  call<true>(`${root(roomId)}/questions/${enc(id)}`, { method: 'DELETE' }, b => (b.ok ? true : undefined));

export const setChatBan = (roomId: string, userId: string, banned: boolean) =>
  call<true>(`${root(roomId)}/ban`, post({ userId, banned }), b => (b.ok ? true : undefined));
