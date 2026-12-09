import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchBoard, sendBoardCommand, type BoardCommand, type BoardResult, type BoardState } from '../../../services/boardService';

/**
 * 语音房 2.0 · 房间看板（V-09）。服务器内存是唯一真相源。
 * 变化经房间事件流的 `board` 通知到达（只带 revision）→ 回 GET；事件流不通时 5 秒轮询兜底。
 * 只接受 revision 不比手里旧的状态（乱序到达的旧响应丢掉）。
 */

export type BoardStatus = 'off' | 'loading' | 'ready' | 'error';
export const BOARD_POLL_DEGRADED_MS = 5_000;

export interface RoomBoard {
  status: BoardStatus;
  state: BoardState | null;
  busy: boolean;
  refresh: () => Promise<void>;
  send: (cmd: BoardCommand, opts?: { withRevision?: boolean }) => Promise<BoardResult>;
}

export function useRoomBoard(roomId: string, enabled: boolean, opts: { realtimeHealthy: boolean }): RoomBoard {
  const [status, setStatus] = useState<BoardStatus>(enabled ? 'loading' : 'off');
  const [state, setState] = useState<BoardState | null>(null);
  const [busy, setBusy] = useState(false);
  const rev = useRef(-1);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const accept = useCallback((s: BoardState) => {
    // 后端回收后 revision 会从 0 重来：board 为空且 revision 更小时也接受
    if (s.revision < rev.current && s.board !== null) return;
    rev.current = s.revision;
    setState(s);
    setStatus('ready');
  }, []);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const r = await fetchBoard(roomId);
    if (!alive.current) return;
    if (r.ok === false) { setStatus(s => (s === 'ready' ? s : 'error')); return; }
    accept(r.state);
  }, [roomId, enabled, accept]);

  useEffect(() => {
    rev.current = -1;
    setState(null);
    if (!enabled) { setStatus('off'); return; }
    setStatus('loading');
    void refresh();
  }, [roomId, enabled, refresh]);

  useEffect(() => {
    if (!enabled || opts.realtimeHealthy) return;
    const t = window.setInterval(() => { void refresh(); }, BOARD_POLL_DEGRADED_MS);
    return () => window.clearInterval(t);
  }, [enabled, opts.realtimeHealthy, refresh]);

  const send = useCallback(async (cmd: BoardCommand, o?: { withRevision?: boolean }) => {
    setBusy(true);
    const r = await sendBoardCommand(roomId, cmd, o?.withRevision ? Math.max(0, rev.current) : undefined);
    if (alive.current) setBusy(false);
    if (r.ok) accept(r.state);
    else if (r.ok === false && r.code === 'CONFLICT') void refresh();
    return r;
  }, [roomId, accept, refresh]);

  return { status, state, busy, refresh, send };
}
