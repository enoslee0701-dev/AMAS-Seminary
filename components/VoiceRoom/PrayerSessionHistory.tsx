import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Clock } from 'lucide-react';
import { PT, prayerCard, MODAL_WIDTH } from './prayerTheme';
import {
  fetchHistory, formatDuration, formatSessionDate,
  type HistoryEntry, type HistoryErrorCode,
} from '../../services/prayerHistoryService';

/**
 * 历次祷告会（Phase 5）。
 *
 * 每一行只放服务端确凿给出的东西：主题、日期、时长、**实际进行过**的项数、带领者。
 * 没有参与人数——见 PrayerSessionSummary 顶部的说明，那些数字没有历史数据支撑。
 *
 * 「进行了 N 项」用的是 visitedItemCount（事件日志重建），不是计划项数。
 * 一场计划了 6 项、只带领了 2 项的祷告会，这里写 2。
 */

interface Props {
  roomId: string;
  onOpenSummary: (sessionId: string) => void;
  onClose: () => void;
}

const PAGE = 20;

/**
 * 失败时说什么、给不给重新加载（C-005）。
 * 403 / 404 是服务端明确的答复，重试一百次也一样，不叫人「稍后再试」；
 * 其余（网络、5xx、答复不成形）才给「重新加载」。
 */
function failureCopy(code: HistoryErrorCode | null): { detail: string; retry: boolean } {
  if (code === 'FORBIDDEN') return { detail: '你现在不是这个房间的成员，看不到它的历史记录。', retry: false };
  if (code === 'NOT_FOUND') return { detail: '服务器上找不到这个房间。', retry: false };
  return { detail: '这次没有连上或服务器没有给出可用的答复，可以重新加载。', retry: true };
}

const PrayerSessionHistory: React.FC<Props> = ({ roomId, onOpenSummary, onClose }) => {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorCode, setErrorCode] = useState<HistoryErrorCode | null>(null);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const serverNow = useRef<number | undefined>(undefined);
  /* 每次加载一个序号：换房间、卸载、重新加载之后，旧请求的答复一律作废 */
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setState('loading');
    setErrorCode(null);
    setMoreFailed(false);
    const r = await fetchHistory(roomId, { limit: PAGE });
    if (mine !== seq.current) return;
    /* 答复不成形（200 但没有 sessions 数组）按失败处理 —— 原来直接读 entries.length 崩掉 */
    if (r.ok && r.data && Array.isArray(r.data.sessions)) {
      setEntries(r.data.sessions);
      setNextBefore(r.data.nextBefore);
      serverNow.current = r.data.serverNow;
      setState('ready');
    } else {
      setErrorCode(r.ok ? null : (r.code ?? null));
      setState('error');
    }
  }, [roomId]);

  useEffect(() => {
    void load();
    return () => { seq.current += 1; };
  }, [load]);

  const loadMore = useCallback(async () => {
    if (nextBefore === null || loadingMore) return;
    setLoadingMore(true);
    const mine = seq.current;
    const r = await fetchHistory(roomId, { limit: PAGE, before: nextBefore });
    if (mine !== seq.current) return;
    if (r.ok && r.data && Array.isArray(r.data.sessions)) {
      // 用 id 去重：分页边界上时间戳相同的两场不会重复插入
      setEntries(prev => {
        const seen = new Set(prev.map(e => e.id));
        return [...prev, ...r.data!.sessions.filter(e => !seen.has(e.id))];
      });
      setNextBefore(r.data.nextBefore);
      setMoreFailed(false);
    } else {
      /* 原来失败时什么都不说，按钮恢复原样，像是没点到 */
      setMoreFailed(true);
    }
    setLoadingMore(false);
  }, [roomId, nextBefore, loadingMore]);

  return (
    <div className={`fixed inset-0 z-[150] ${MODAL_WIDTH} flex flex-col`} style={{ background: PT.page }}>
      <header
        className="shrink-0 flex items-center gap-2 px-4"
        style={{
          paddingTop: 'calc(var(--safe-top, 0px) + 10px)', paddingBottom: 12,
          background: PT.page, borderBottom: `1px solid ${PT.divider}`,
        }}
      >
        <button onClick={onClose} aria-label="返回" className="p-1.5 -ml-1.5 active:scale-90" style={{ color: PT.navy }}>
          <ArrowLeft size={20} />
        </button>
        <h2 className="font-bold text-[16px]" style={{ color: PT.navy }}>历次祷告会</h2>
      </header>

      <div className="flex-1 overflow-y-auto scrollbar-hide px-4 py-4"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 28px)' }}>

        {state === 'loading' && (
          <div className="animate-pulse space-y-2.5">
            {[0, 1, 2].map(i => <div key={i} className="h-20 rounded-2xl" style={{ background: PT.neutralWash }} />)}
          </div>
        )}

        {state === 'error' && (() => {
          const copy = failureCopy(errorCode);
          return (
            <div role="status" className="text-center mt-16 px-6">
              <p className="text-[13px] leading-relaxed" style={{ color: PT.muted }}>
                没能取到历史记录。<br />{copy.detail}
              </p>
              {copy.retry && (
                <button
                  onClick={() => void load()}
                  className="mt-4 px-5 rounded-full text-[13px] font-semibold active:scale-[.98] transition-transform"
                  style={{ minHeight: 44, background: PT.neutralWash, color: PT.body }}
                >
                  重新加载
                </button>
              )}
            </div>
          );
        })()}

        {state === 'ready' && entries.length === 0 && (
          <div className="text-center mt-20 px-6">
            <p className="text-[14px] font-semibold" style={{ color: PT.navy }}>还没有结束过的祷告会</p>
            <p className="text-[12.5px] mt-2 leading-relaxed" style={{ color: PT.muted }}>
              祷告会结束后会自动留在这里，可以随时回来看看那天一同祷告了什么。
            </p>
          </div>
        )}

        {state === 'ready' && entries.length > 0 && (
          <>
            <ul className="space-y-2.5">
              {entries.map(e => (
                <li key={e.id}>
                  <button
                    onClick={() => onOpenSummary(e.id)}
                    className="w-full text-left flex items-center gap-3 px-4 py-3.5 active:scale-[.985] transition-transform"
                    style={prayerCard}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[14.5px] truncate" style={{ color: PT.navy }}>
                        {e.title || '祷告会'}
                      </p>
                      <p className="text-[12px] mt-1" style={{ color: PT.muted }}>
                        {formatSessionDate(e.endedAt, serverNow.current) ?? '时间未记录'}
                      </p>
                      <div className="flex items-center gap-3 mt-2">
                        <span className="flex items-center gap-1 text-[11.5px]" style={{ color: PT.faint }}>
                          <Clock size={11} />{formatDuration(e.durationMs) ?? '时长未记录'}
                        </span>
                        {/* 实际进行过的项数，不是计划项数 */}
                        <span className="text-[11.5px]" style={{ color: PT.faint }}>
                          进行了 {e.visitedItemCount} 项
                        </span>
                        {e.facilitator && (
                          <span className="text-[11.5px] truncate" style={{ color: PT.faint }}>
                            {e.facilitator.name} 带领
                          </span>
                        )}
                      </div>
                    </div>
                    <ChevronRight size={17} className="shrink-0" style={{ color: PT.faint }} />
                  </button>
                </li>
              ))}
            </ul>

            {moreFailed && (
              <p role="status" className="text-[12px] text-center mt-4" style={{ color: PT.muted }}>
                更早的祷告会没有加载出来，可以再点一次。
              </p>
            )}
            {nextBefore !== null && (
              <button
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="w-full mt-4 py-3 rounded-2xl text-[13px] font-semibold active:scale-[.98] transition-transform disabled:opacity-50"
                style={{ background: PT.neutralWash, color: PT.body }}
              >
                {loadingMore ? '加载中…' : '加载更早的祷告会'}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default PrayerSessionHistory;
