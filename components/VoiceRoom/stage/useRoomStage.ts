import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchStage, isStageBackendConfigured, sendStageCommand,
  type StageCommand, type StageResult, type StageView,
} from '../../../services/stageService';

/**
 * 语音房 2.0 · 台上状态（V-05）。
 *
 * 只做三件事：拉取、发命令、按需刷新。**不在本地改台上状态**——
 * 命令成功后用服务器返回的视图替换；失败如实把错误码交给调用方。
 *
 * 刷新来源：
 *   · 房间事件流的 `stage` 通知 → 调用方把 `refresh` 接到 usePrayerRoomRealtime 的 onStage；
 *   · 兜底轮询：事件流健康时 30 秒一次（自愈），不健康时 5 秒一次（台上变化要及时）；
 *   · 冲突（CONFLICT）后立即刷新一次。
 *
 * 旧响应不会覆盖新状态：只接受 revision ≥ 当前的视图。
 */

export type StageStatus = 'off' | 'loading' | 'ready' | 'error';

export interface RoomStage {
  status: StageStatus;
  view: StageView | null;
  /** 有命令在路上（按钮显示忙碌，防连点）。 */
  busy: boolean;
  send: (cmd: StageCommand, opts?: { withRevision?: boolean }) => Promise<StageResult>;
  refresh: () => Promise<void>;
  /** 服务器时间 - 本机时间（毫秒），倒计时用。 */
  skewMs: number;
}

export const STAGE_POLL_HEALTHY_MS = 30_000;
export const STAGE_POLL_DEGRADED_MS = 5_000;

export function useRoomStage(
  roomId: string,
  enabled: boolean,
  opts: { realtimeHealthy?: boolean; onRemoved?: () => void } = {},
): RoomStage {
  const on = enabled && isStageBackendConfigured();
  const [status, setStatus] = useState<StageStatus>(on ? 'loading' : 'off');
  const [view, setView] = useState<StageView | null>(null);
  const [busy, setBusy] = useState(false);
  const [skewMs, setSkew] = useState(0);
  const viewRef = useRef<StageView | null>(null);
  const alive = useRef(true);
  const inflight = useRef<Promise<void> | null>(null);
  const removedFired = useRef(false);
  const onRemoved = useRef(opts.onRemoved);
  onRemoved.current = opts.onRemoved;

  const accept = useCallback((v: StageView) => {
    const cur = viewRef.current;
    if (cur && cur.stage.roomId === v.stage.roomId && v.stage.revision < cur.stage.revision) return;
    viewRef.current = v;
    setView(v);
    setSkew(v.stage.serverNow - Date.now());
    setStatus('ready');
    if (v.me.removed && !removedFired.current) {
      removedFired.current = true;
      onRemoved.current?.();
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!on) return;
    if (inflight.current) return inflight.current;   // 合并并发刷新
    const p = (async () => {
      const r = await fetchStage(roomId);
      if (!alive.current) return;
      if (r.ok) accept(r.view);
      else if (!viewRef.current) setStatus('error');
      // 已有视图时刷新失败：保留上一次的真实状态，不清空，也不编造
    })();
    inflight.current = p;
    try { await p; } finally { inflight.current = null; }
  }, [on, roomId, accept]);

  const send = useCallback(async (cmd: StageCommand, o: { withRevision?: boolean } = {}) => {
    setBusy(true);
    try {
      const rev = o.withRevision ? viewRef.current?.stage.revision : undefined;
      const r = await sendStageCommand(roomId, cmd, rev);
      if (!alive.current) return r;
      if (r.ok) accept(r.view);
      else if (r.ok === false && (r.code === 'CONFLICT' || r.code === 'REMOVED')) void refresh();
      return r;
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [roomId, accept, refresh]);

  // 换房间：清掉上一个房间的视图
  useEffect(() => {
    alive.current = true;
    viewRef.current = null;
    removedFired.current = false;
    setView(null);
    setStatus(on ? 'loading' : 'off');
    if (on) void refresh();
    return () => { alive.current = false; };
  }, [roomId, on, refresh]);

  const pollMs = opts.realtimeHealthy ? STAGE_POLL_HEALTHY_MS : STAGE_POLL_DEGRADED_MS;
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, pollMs);
    return () => window.clearInterval(t);
  }, [on, pollMs, refresh]);

  return { status, view, busy, send, refresh, skewMs };
}
