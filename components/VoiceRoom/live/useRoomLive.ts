import { useCallback, useEffect, useRef, useState } from 'react';
import {
  askQuestion, deleteChat, deleteQuestion, fetchLive, markQuestionAnswered, sendChat, sendReaction, setChatBan,
  upvoteQuestion,
  type ChatMessage, type LiveEvent, type LiveResult, type QuestionView, type ReactionKind, type ReactionSummary,
} from '../../../services/liveService';

/**
 * 语音房 2.0 · 公屏 / 回应 / 提问（V-06）。设计文档 §6.6、§6.8。
 *
 * 服务器内存是唯一真相源。进房先 GET /live/recent 拿全量；之后公屏与回应经房间事件流的 `live` 事件
 * 直接到达（onLive），提问只收到「有变化」再回 GET。事件流不通时 5 秒轮询兜底。
 *
 * 「近 1 分钟 N 人回应」只会少算不会多算：进房时服务器给的人数与本机收到的回应各算一份，取较大的那个。
 */

export type LiveStatus = 'off' | 'loading' | 'ready' | 'error';
export const LIVE_POLL_DEGRADED_MS = 5_000;
const REACTION_WINDOW_MS = 60_000;
const BURST_MS = 2_500;
const CHAT_KEEP = 100;

export interface ReactionBurst { id: number; kind: ReactionKind }

export interface RoomLive {
  status: LiveStatus;
  chat: ChatMessage[];
  questions: QuestionView[];
  /** 近 1 分钟回应过的人数。 */
  reactionPeople: number;
  /** 刚收到的回应（几秒后自动消失），用来画飘起的符号。 */
  bursts: ReactionBurst[];
  banned: boolean;
  /** 本场被禁言的人（只有主持拿得到）。 */
  bannedList: string[];
  onLive: (e: LiveEvent) => void;
  refresh: () => Promise<void>;
  sendChat: (text: string) => Promise<LiveResult<ChatMessage>>;
  deleteChat: (id: string) => Promise<LiveResult<true>>;
  react: (kind: ReactionKind) => Promise<LiveResult<ReactionSummary>>;
  ask: (text: string, anonymous: boolean) => Promise<LiveResult<QuestionView>>;
  upvote: (id: string, on: boolean) => Promise<LiveResult<QuestionView>>;
  markAnswered: (id: string, answered: boolean) => Promise<LiveResult<QuestionView>>;
  deleteQuestion: (id: string) => Promise<LiveResult<true>>;
  setBan: (userId: string, banned: boolean) => Promise<LiveResult<true>>;
}

export function useRoomLive(roomId: string, enabled: boolean, opts: { meId: string; realtimeHealthy: boolean }): RoomLive {
  const [status, setStatus] = useState<LiveStatus>(enabled ? 'loading' : 'off');
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [questions, setQuestions] = useState<QuestionView[]>([]);
  const [banned, setBanned] = useState(false);
  const [bannedList, setBannedList] = useState<string[]>([]);
  const [bursts, setBursts] = useState<ReactionBurst[]>([]);
  const [baseline, setBaseline] = useState<{ people: number; at: number }>({ people: 0, at: 0 });
  const [, setTick] = useState(0);
  const seen = useRef<{ userId: string; at: number }[]>([]);
  const burstSeq = useRef(0);
  const alive = useRef(true);
  const meId = opts.meId;

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const r = await fetchLive(roomId);
    if (!alive.current) return;
    if (r.ok === false) { setStatus(s => (s === 'ready' ? s : 'error')); return; }
    setChat(r.value.chat);
    setQuestions(r.value.questions);
    setBanned(r.value.me.banned);
    setBannedList(r.value.banned);
    setBaseline({ people: r.value.reactions.people, at: Date.now() });
    setStatus('ready');
  }, [roomId, enabled]);

  useEffect(() => {
    setChat([]); setQuestions([]); setBanned(false); setBannedList([]); setBursts([]);
    seen.current = [];
    if (!enabled) { setStatus('off'); return; }
    setStatus('loading');
    void refresh();
  }, [roomId, enabled, refresh]);

  // 事件流不通：5 秒轮询兜底（通的时候由 onFullRefresh / live 事件负责）
  useEffect(() => {
    if (!enabled || opts.realtimeHealthy) return;
    const t = window.setInterval(() => { void refresh(); }, LIVE_POLL_DEGRADED_MS);
    return () => window.clearInterval(t);
  }, [enabled, opts.realtimeHealthy, refresh]);

  // 「近 1 分钟」随时间过期：有数字时每 5 秒重算一次
  useEffect(() => {
    if (!enabled) return;
    const t = window.setInterval(() => setTick(n => n + 1), 5_000);
    return () => window.clearInterval(t);
  }, [enabled]);

  const addChat = useCallback((m: ChatMessage) => {
    setChat(prev => (prev.some(x => x.id === m.id) ? prev : [...prev, m].slice(-CHAT_KEEP)));
  }, []);

  /** 按本机收到的时间计（不用服务器时间，免得两边时钟不一致）。 */
  const addReaction = useCallback((userId: string, kind: ReactionKind) => {
    const at = Date.now();
    seen.current = [...seen.current.filter(x => at - x.at < REACTION_WINDOW_MS), { userId, at }];
    burstSeq.current += 1;
    const id = burstSeq.current;
    setBursts(prev => [...prev.slice(-7), { id, kind }]);
    window.setTimeout(() => { if (alive.current) setBursts(prev => prev.filter(b => b.id !== id)); }, BURST_MS);
    setTick(n => n + 1);
  }, []);

  const onLive = useCallback((e: LiveEvent) => {
    switch (e.type) {
      case 'chat': addChat(e.message); break;
      case 'chat_deleted': setChat(prev => prev.filter(m => m.id !== e.id)); break;
      case 'react': addReaction(e.userId, e.kind); break;
      case 'questions': void refresh(); break;
      case 'banned':
        if (e.userId === meId) setBanned(e.banned);
        else setBannedList(prev => (e.banned ? [...new Set([...prev, e.userId])] : prev.filter(x => x !== e.userId)));
        break;
      default: break;
    }
  }, [addChat, addReaction, refresh, meId]);

  const now = Date.now();
  const local = new Set(seen.current.filter(x => now - x.at < REACTION_WINDOW_MS).map(x => x.userId)).size;
  const reactionPeople = Math.max(local, now - baseline.at < REACTION_WINDOW_MS ? baseline.people : 0);

  const replaceQuestion = (q: QuestionView) => setQuestions(prev => prev.map(x => (x.id === q.id ? q : x)));

  return {
    status, chat, questions, reactionPeople, bursts, banned, bannedList, onLive, refresh,
    sendChat: async (text) => {
      const r = await sendChat(roomId, text);
      if (r.ok) addChat(r.value);
      else if (r.ok === false && r.code === 'BANNED') setBanned(true);
      return r;
    },
    deleteChat: async (id) => {
      const r = await deleteChat(roomId, id);
      if (r.ok || (r.ok === false && r.code === 'NOT_FOUND')) setChat(prev => prev.filter(m => m.id !== id));
      return r;
    },
    react: async (kind) => {
      const r = await sendReaction(roomId, kind);
      if (r.ok) addReaction(meId, kind);
      else if (r.ok === false && r.code === 'BANNED') setBanned(true);
      return r;
    },
    ask: async (text, anonymous) => {
      const r = await askQuestion(roomId, text, anonymous);
      if (r.ok) setQuestions(prev => (prev.some(x => x.id === r.value.id) ? prev : [...prev, r.value]));
      else if (r.ok === false && r.code === 'BANNED') setBanned(true);
      return r;
    },
    upvote: async (id, on) => {
      const r = await upvoteQuestion(roomId, id, on);
      if (r.ok) replaceQuestion(r.value);
      return r;
    },
    markAnswered: async (id, answered) => {
      const r = await markQuestionAnswered(roomId, id, answered);
      if (r.ok) replaceQuestion(r.value);
      return r;
    },
    deleteQuestion: async (id) => {
      const r = await deleteQuestion(roomId, id);
      if (r.ok || (r.ok === false && r.code === 'NOT_FOUND')) setQuestions(prev => prev.filter(x => x.id !== id));
      return r;
    },
    setBan: async (userId, b) => {
      const r = await setChatBan(roomId, userId, b);
      if (r.ok) setBannedList(prev => (b ? [...new Set([...prev, userId])] : prev.filter(x => x !== userId)));
      return r;
    },
  };
}
