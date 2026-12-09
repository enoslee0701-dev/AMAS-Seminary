import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveEvent } from '../../services/liveService';
import { fetchAuthed } from '../../services/authService';

/**
 * 祷告室 Realtime 通道（Phase 3）。
 *
 * ## 定位：Realtime 不是新的 State Store
 * 它只回答「服务器有东西变了」。收到事件后**不** setState(event.payload)，
 * 而是 invalidate → 回 REST 拿 canonical state。因此重复、乱序、reconnect replay
 * 都不会造成重复代祷 / 重复计数 / 重复推进（§26）。
 *
 * ## Transport：authenticated fetch streaming
 * 本项目 JWT 只走 Authorization 头，而 EventSource / WebSocket 都不能设自定义头，
 * 用它们就得把 token 放 URL。这里用 fetch + ReadableStream 读 SSE 文本流。
 *
 * ## 三条纪律
 * 1. 连接就绪后**立即 full refresh**——连接建立前发生的变化不能遗漏（§10）。
 * 2. 短时间内多个同类事件做 coalescing（120ms），只 refresh 一次（§11）。
 * 3. 页面重新可见时**立即 authoritative refresh**，不靠事件慢慢追赶（§15/§16）。
 *
 * 断线时静默重连（指数退避 + 抖动），**不显示吓人的「离线」全屏提示**（§13）；
 * polling 作为自愈通道保留，由 `healthy` 驱动快慢档（§14）。
 */

export type RoomEventType = 'session.changed' | 'prayer.changed' | 'theme.changed' | 'moderation.changed';

export interface RealtimeHandlers {
  onSession?: () => void;
  onPrayer?: () => void;
  onTheme?: () => void;
  onModeration?: () => void;
  /** 语音房 2.0：台上（麦位 / 举手 / 计时）有变化。事件只带 revision，收到后回 GET /stage。 */
  onStage?: () => void;
  /**
   * 语音房 2.0（V-06）：公屏 / 回应 / 提问 / 禁言。公屏和回应直接带内容（只在服务器内存、只发本房成员），
   * 不合并、不推进 cursor；提问只是「有变化」，收到后回 GET /live/recent。
   */
  onLive?: (e: LiveEvent) => void;
  /** V-09：房间看板（歌词 / 提纲 / 轮流读经）有变化。只带 revision，收到后回 GET /board。 */
  onBoard?: () => void;
  /** 连接就绪 / 重新可见时的全量刷新 */
  onFullRefresh?: () => void;
  /**
   * 失去访问权，realtime 已停止重连（C-008）：
   * membership_revoked = 服务端复查发现已不是成员；forbidden / not_found = 建连被 403 / 404。
   */
  onAccessLost?: (reason: AccessLostReason) => void;
}

export type AccessLostReason = 'membership_revoked' | 'forbidden' | 'not_found';

/** 不是断线，是服务端明确不让连了 —— 重连一百次也一样。 */
class AccessLostError extends Error {
  constructor(readonly reason: AccessLostReason) { super(`realtime access lost: ${reason}`); }
}

const COALESCE_MS = 120;
const MAX_BACKOFF_MS = 30_000;
/**
 * 多久一个字节都没收到就当连接已经死了。服务端每 25s 发一次 `: hb` 心跳
 * （routes/roomStream.ts 的 HEARTBEAT_MS），这里留出两个多心跳周期的余量。
 * 半开的 TCP（切网、休眠唤醒）上 `reader.read()` 可能永远不返回，没有它就永远等下去。
 */
const STALL_MS = 60_000;

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export function usePrayerRoomRealtime(roomId: string, enabled: boolean, handlers: RealtimeHandlers) {
  const [healthy, setHealthy] = useState(false);
  const [lastEventId, setLastEventId] = useState(0);
  const hRef = useRef(handlers);
  hRef.current = handlers;

  const cursor = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const retry = useRef(0);
  const retryTimer = useRef<number>(0);
  /**
   * `healthy` 的同步镜像，给事件监听器读。监听器挂在只随 enabled / connect 重建的
   * effect 里，直接读 state 读到的永远是挂载那一刻的 false —— 原来就是这样，
   * 于是连接健康时每次切回前台都再开一条流。
   */
  const healthyRef = useRef(false);
  /** 失去访问权之后不再重连，直到这个 hook 为新的房间 / 新一次启用重新开始（C-008）。 */
  const accessLost = useRef(false);
  const markHealthy = useCallback((v: boolean) => { healthyRef.current = v; setHealthy(v); }, []);
  const alive = useRef(true);
  const pendingTypes = useRef<Set<RoomEventType>>(new Set());
  /** stage 通知不在事件日志里（没有 eventId / type），单独记一个「待刷新」标记，与其它事件一起合并。 */
  const stageDirty = useRef(false);
  const boardDirty = useRef(false);
  const coalesceTimer = useRef<number>(0);

  /** §11 合并短时间内的多个事件，最后只刷新一次。 */
  const scheduleInvalidate = useCallback((type: RoomEventType | 'stage' | 'board') => {
    if (type === 'stage') stageDirty.current = true;
    else if (type === 'board') boardDirty.current = true;
    else pendingTypes.current.add(type);
    window.clearTimeout(coalesceTimer.current);
    coalesceTimer.current = window.setTimeout(() => {
      const types = new Set(pendingTypes.current);
      pendingTypes.current.clear();
      const h = hRef.current;
      if (stageDirty.current) { stageDirty.current = false; h.onStage?.(); }
      if (boardDirty.current) { boardDirty.current = false; h.onBoard?.(); }
      if (types.has('session.changed')) h.onSession?.();
      if (types.has('theme.changed')) h.onTheme?.();
      // moderation 也影响代祷墙的可见内容，合并为一次刷新
      if (types.has('prayer.changed') || types.has('moderation.changed')) {
        h.onPrayer?.();
        if (types.has('moderation.changed')) h.onModeration?.();
      }
    }, COALESCE_MS);
  }, []);

  const connect = useCallback(async () => {
    const base = apiBase();
    if (!base || !alive.current || accessLost.current) return;
    /* 同一时刻只保留一条流：取消还没到点的退避重连，中止上一条（若还开着） */
    window.clearTimeout(retryTimer.current);
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    let stallTimer = 0;
    const armStall = () => {
      window.clearTimeout(stallTimer);
      stallTimer = window.setTimeout(() => ctl.abort(), STALL_MS);
    };
    try {
      const url = `${base}/api/rooms/${encodeURIComponent(roomId)}/stream`
        + (cursor.current ? `?since=${cursor.current}` : '');
      const res = await fetchAuthed(url, { signal: ctl.signal, headers: { Accept: 'text/event-stream' } });
      if (res.status === 403) throw new AccessLostError('forbidden');
      if (res.status === 404) throw new AccessLostError('not_found');
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);

      retry.current = 0;
      if (!alive.current) return;
      markHealthy(true);
      // §10 连接就绪先做一次全量刷新——建立连接前的变化不能遗漏
      hRef.current.onFullRefresh?.();

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      armStall();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        armStall();   // 心跳 `: hb` 也算数
        buf += decoder.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(chunk)?.[1];
          const dt = /^data: (.+)$/m.exec(chunk)?.[1];
          if (!ev || !dt) continue;          // 心跳 `: hb` 走这里
          let parsed: { cursor?: number; eventId?: number; type?: RoomEventType };
          try { parsed = JSON.parse(dt); } catch { continue; }
          if (ev === 'ready') {
            if (typeof parsed.cursor === 'number') cursor.current = Math.max(cursor.current, parsed.cursor);
          } else if (ev === 'stage') {
            // 台上状态在服务器内存里，不走事件日志、不推进 cursor
            scheduleInvalidate('stage');
          } else if (ev === 'board') {
            scheduleInvalidate('board');
          } else if (ev === 'live') {
            if (typeof (parsed as { type?: unknown }).type === 'string') hRef.current.onLive?.(parsed as unknown as LiveEvent);
          } else if (ev === 'closed') {
            const reason = (parsed as { reason?: unknown }).reason;
            throw reason === 'membership_revoked'
              ? new AccessLostError('membership_revoked')
              : new Error('closed by server');
          } else if (parsed.eventId && parsed.type) {
            cursor.current = Math.max(cursor.current, parsed.eventId);
            setLastEventId(cursor.current);
            scheduleInvalidate(parsed.type);
          }
        }
      }
      throw new Error('stream ended');
    } catch (err) {
      /* 已被新连接取代（它中止了这一条）：重连由新连接负责，这里不再排一次 */
      if (!alive.current || abort.current !== ctl) return;
      markHealthy(false);
      if (err instanceof AccessLostError) {
        /* 原来按普通断线退避重连 → 403 → 再退避……上限 30s 一次永不停止 */
        accessLost.current = true;
        hRef.current.onAccessLost?.(err.reason);
        return;
      }
      // §13 静默重连：指数退避 + 抖动，上限 30s。不显示全屏错误。
      const wait = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** retry.current) * (0.7 + Math.random() * 0.6);
      retry.current = Math.min(retry.current + 1, 5);
      retryTimer.current = window.setTimeout(() => { if (alive.current) void connect(); }, wait);
    } finally {
      window.clearTimeout(stallTimer);
    }
  }, [roomId, scheduleInvalidate, markHealthy]);

  useEffect(() => {
    if (!enabled) { markHealthy(false); return; }
    alive.current = true;
    accessLost.current = false;
    void connect();

    // §15/§16 重新可见 → 立即 authoritative refresh，不靠事件慢慢追赶
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      hRef.current.onFullRefresh?.();
      if (!healthyRef.current && !accessLost.current) { retry.current = 0; void connect(); }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);

    return () => {
      alive.current = false;
      window.clearTimeout(coalesceTimer.current);
      window.clearTimeout(retryTimer.current);
      abort.current?.abort();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      markHealthy(false);
    };
    // healthy 变化不应重建连接，故不入依赖；监听器读 healthyRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, connect]);

  return { healthy, lastEventId };
}
