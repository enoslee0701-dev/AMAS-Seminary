import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff, Eye, Flag, Trash2, Check } from 'lucide-react';
import {
  isPrayerBackendConfigured, fetchPrayerRoom, postPrayerShare, deletePrayerShare,
  setIntercession, reportShare, setShareHidden, relativeTime, POLL_MS,
  REPORT_REASON_LABEL, type ReportReason, type PrayerShare,
} from '../../services/prayerRoomService';
import { failed, failureMessage } from '../../services/apiResult';
import { didNotHappen } from '../../services/writeOutcome';

/**
 * 交通室分享墙（P1-3）。
 *
 * 复用祷告室的分享机制（`prayer_shares` / `prayer_intercessions`，按 room_id 分区），
 * 不建平行表、不改表名 —— 匿名、举报、隐藏、软删除整条治理链由后端原样提供：
 *
 *   匿名        后端不向任何人返回作者（房主 / moderator 也拿不到）
 *   删除        作者的权利；隐藏是 manager 的治理手段，两者分开
 *   跨房隔离    接口按 roomId + membership 守卫，交通室看不到祷告室的分享
 *   失败隔离    这块挂了只影响这块，房间其余部分照常
 *
 * 只显示服务端真答复的内容：没配后端、没加载出来、加载失败各说各的，
 * 不拿空墙冒充「还没有人分享」，也不补任何示例内容。
 */

interface Props {
  roomId: string;
  /** 已经 join（建了 membership）。没 join 之前读分享一律 403，所以先不读。 */
  ready: boolean;
  showToast: (msg: string) => void;
  /**
   * mission = 宣教分享房的代祷墙（V-11b，§5.9）：同一套机制，换标题与提示；默认匿名；
   * 输入框上方始终提醒「不要写真实地名、人名」。
   * study = 查经室的应用墙（V-15，§5.4 P1）：查经结束时每人写一句「我的应用」，可匿名。
   */
  variant?: 'fellowship' | 'mission' | 'study';
}

const MAX_TEXT = 500;

const COPY = {
  fellowship: {
    title: '分享墙', placeholder: '分享这周的生活点滴或一件感恩的事', field: '分享内容', empty: '还没有人分享。',
    note: '分享仅本房间成员可见，发布者可随时删除。请勿填写他人的病历、住址等敏感信息。',
  },
  mission: {
    title: '代祷墙', placeholder: '写下工场的代祷事项', field: '代祷事项', empty: '还没有代祷事项。',
    note: '代祷事项仅本房间成员可见，发布者可随时删除；但挡不住有人截屏或转述。',
  },
  study: {
    title: '应用墙', placeholder: '写一句：这次查经后，这一周我想做出的改变', field: '我的应用', empty: '还没有人写应用。',
    note: '应用仅本房间成员可见，发布者可随时删除；可以匿名。别人的应用可以点「为此代祷」。',
  },
} as const;

const FellowshipShareWall: React.FC<Props> = ({ roomId, ready, showToast, variant = 'fellowship' }) => {
  const copy = COPY[variant];
  const anonDefault = variant === 'mission';
  const backend = isPrayerBackendConfigured();
  const [shares, setShares] = useState<PrayerShare[]>([]);
  const [isManager, setIsManager] = useState(false);
  const [serverTime, setServerTime] = useState(() => Date.now());
  /** loaded = 问到过一次；failed = 最近一次没问到。两者分开，空墙才可信。 */
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState('');
  const [anonymous, setAnonymous] = useState(anonDefault);
  const [posting, setPosting] = useState(false);
  const [reportFor, setReportFor] = useState<string | null>(null);
  /** 换房间 / 卸载后到达的旧响应不许写进来。 */
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const my = ++seq.current;
    const s = await fetchPrayerRoom(roomId);
    if (my !== seq.current) return;
    if (s) {
      setShares(s.shares); setIsManager(Boolean(s.isManager)); setServerTime(s.serverTime);
      setLoaded(true); setLoadFailed(false);
    } else {
      setLoadFailed(true);
    }
  }, [roomId]);

  useEffect(() => {
    setShares([]); setLoaded(false); setLoadFailed(false);
    if (!backend || !ready) return;
    void refresh();
    const poll = window.setInterval(() => { void refresh(); }, POLL_MS);
    return () => { window.clearInterval(poll); seq.current++; };
  }, [backend, ready, refresh]);

  /**
   * 幂等键跟着「这一次要发的东西」走（正文 + 匿名 + 房间）：
   * 结果不明时原样重试不会落成两条；改了内容就是另一次发布。
   */
  const idem = useRef<{ key: string; text: string; anon: boolean; roomId: string } | null>(null);
  const keyFor = (text: string, anon: boolean) => {
    const cur = idem.current;
    if (cur && cur.text === text && cur.anon === anon && cur.roomId === roomId) return cur.key;
    const key = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    idem.current = { key, text, anon, roomId };
    return key;
  };

  const publish = async () => {
    const text = draft.trim();
    if (!text || posting) return;
    setPosting(true);
    const r = await postPrayerShare(roomId, text, anonymous, keyFor(text, anonymous));
    setPosting(false);
    if (failed(r)) {
      showToast(didNotHappen(r.reason)
        ? `${failureMessage(r.reason, '发布分享')}这条分享没有送出，内容已保留。`
        : `${failureMessage(r.reason, '发布分享')}是否已经送到还不确定；内容已保留，原样重试不会重复。`);
      return;
    }
    idem.current = null;
    setDraft(''); setAnonymous(anonDefault);
    showToast('已发布，仅本房间成员可见');
    void refresh();
  };

  const toggleIntercede = async (s: PrayerShare) => {
    const r = await setIntercession(roomId, s.id, !s.didIntercede);
    if (failed(r)) {
      showToast(didNotHappen(r.reason)
        ? failureMessage(r.reason, s.didIntercede ? '取消代祷' : '为此代祷')
        : `${failureMessage(r.reason, s.didIntercede ? '取消代祷' : '为此代祷')}是否生效还不确定，刷新后再看一眼。`);
    }
    void refresh();
  };

  const remove = async (s: PrayerShare) => {
    const r = await deletePrayerShare(roomId, s.id);
    showToast(failed(r)
      ? (didNotHappen(r.reason)
          ? `${failureMessage(r.reason, '删除分享')}这条内容没有改动。`
          : `${failureMessage(r.reason, '删除分享')}是否生效还不确定，刷新后再看一眼。`)
      : '已删除');
    void refresh();
  };

  const toggleHidden = async (s: PrayerShare) => {
    const r = await setShareHidden(roomId, s.id, !s.hidden, '管理员处理');
    showToast(failed(r)
      ? (didNotHappen(r.reason)
          ? `${failureMessage(r.reason, s.hidden ? '取消隐藏' : '隐藏内容')}这条内容没有改动。`
          : `${failureMessage(r.reason, s.hidden ? '取消隐藏' : '隐藏内容')}是否生效还不确定，刷新后再看一眼。`)
      : (s.hidden ? '已取消隐藏' : '已隐藏该内容'));
    void refresh();
  };

  const report = async (s: PrayerShare, reason: ReportReason) => {
    const r = await reportShare(roomId, s.id, reason);
    setReportFor(null);
    showToast(failed(r)
      ? (didNotHappen(r.reason)
          ? `${failureMessage(r.reason, '举报')}这次举报没有送出。`
          : `${failureMessage(r.reason, '举报')}是否已送到还不确定，稍后可以再看一次。`)
      : (r.data.created ? '已收到你的举报' : '你已举报过这条内容'));
  };

  const authorOf = (s: PrayerShare) =>
    s.authorState === 'deleted_account' ? '已注销用户'
      : s.isAnonymous ? '一位弟兄姊妹'
        : s.isMine ? '我'
          : (s.authorName || '弟兄姊妹');

  const retry = (
    <button onClick={() => { void refresh(); }}
      className="mt-2 min-h-[44px] px-4 rounded-full bg-white/10 text-[12px] font-bold text-white active:scale-95">
      重新加载{copy.title}
    </button>
  );

  return (
    <section aria-label={copy.title} className="rounded-2xl border border-white/10 bg-white/5 px-3.5 py-3">
      <h3 className="text-[12px] font-bold tracking-wide text-white/70">{copy.title}</h3>

      {!backend ? (
        <p role="status" className="text-[12px] text-white/45 mt-2">{copy.title}需要连接服务器，当前未配置后端地址。</p>
      ) : (
        <>
          <div className="mt-2.5">
            {variant === 'mission' && (
              <p id="mission-wall-warning" className="mb-2 text-[12px] font-bold text-amber-200">
                不要写真实地名、人名、机构名，用「某地」「某弟兄」代替。
              </p>
            )}
            <textarea
              value={draft}
              onChange={e => setDraft(e.target.value.slice(0, MAX_TEXT))}
              placeholder={copy.placeholder}
              aria-label={copy.field}
              aria-describedby={variant === 'mission' ? 'mission-wall-warning' : undefined}
              rows={2}
              className="w-full rounded-xl bg-black/20 border border-white/10 px-3 py-2 text-[14px] text-white placeholder-white/30 outline-none focus:border-white/25 resize-none"
            />
            <div className="flex items-center justify-between mt-1.5">
              <button onClick={() => setAnonymous(a => !a)} aria-pressed={anonymous}
                className={`min-h-[44px] inline-flex items-center gap-1.5 text-[12px] font-bold ${anonymous ? 'text-emerald-300' : 'text-white/45'}`}>
                <EyeOff size={12} /> 匿名发布
              </button>
              <button onClick={() => { void publish(); }} disabled={!draft.trim() || posting || !ready}
                className="min-h-[44px] px-4 rounded-full bg-emerald-600 text-white text-[12px] font-bold disabled:opacity-40 active:scale-95">
                {posting ? '发布中…' : '发布'}
              </button>
            </div>
          </div>

          {loadFailed && shares.length > 0 && (
            <div className="mt-2">
              <p className="text-[12px] text-white/45">{copy.title}刷新失败，下面是上次取到的内容。</p>
              {retry}
            </div>
          )}

          {shares.length === 0 ? (
            <div className="mt-3 text-center">
              {loadFailed ? (
                <>
                  <p role="status" className="text-[12px] text-white/55">{copy.title}没有加载出来，现在看不到房间里的{variant === 'mission' ? '代祷事项' : variant === 'study' ? '应用' : '分享'}。</p>
                  {retry}
                </>
              ) : (
                <p className="text-[12px] text-white/45">{loaded ? copy.empty : '正在加载…'}</p>
              )}
            </div>
          ) : (
            <ul className="mt-2">
              {shares.map((s, i) => (
                <li key={s.id} className={`py-3 ${i ? 'border-t border-white/10' : ''}`}>
                  <div className="flex items-center gap-2">
                    <bdi dir="auto" className="text-[12px] font-bold text-white truncate">{authorOf(s)}</bdi>
                    {s.isAnonymous && <EyeOff size={10} className="text-white/35 shrink-0" />}
                    <span className="text-[12px] text-white/35 shrink-0">{relativeTime(s.createdAt, serverTime)}</span>
                    <div className="ml-auto flex items-center">
                      {s.isMine && (
                        <button onClick={() => { void remove(s); }} aria-label="删除"
                          className="w-11 h-11 -my-3 flex items-center justify-center text-white/35 active:scale-90">
                          <Trash2 size={12} />
                        </button>
                      )}
                      {!s.isMine && (
                        <button onClick={() => setReportFor(reportFor === s.id ? null : s.id)} aria-label="举报"
                          className="w-11 h-11 -my-3 flex items-center justify-center text-white/35 active:scale-90">
                          <Flag size={12} />
                        </button>
                      )}
                      {isManager && (
                        <button onClick={() => { void toggleHidden(s); }} aria-label={s.hidden ? '取消隐藏' : '隐藏'}
                          className={`w-11 h-11 -my-3 flex items-center justify-center active:scale-90 ${s.hidden ? 'text-amber-300' : 'text-white/35'}`}>
                          {s.hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                      )}
                    </div>
                  </div>
                  <bdi dir="auto" className={`block text-[14px] leading-[1.7] mt-1 break-words ${s.hidden ? 'italic text-white/35' : 'text-white/85'}`}
                    style={{ unicodeBidi: 'plaintext' }}>
                    {s.text}
                  </bdi>
                  <div className="flex items-center gap-3 mt-2">
                    <button onClick={() => { void toggleIntercede(s); }} aria-pressed={s.didIntercede} aria-label="为此代祷"
                      className={`min-h-[44px] -my-2 inline-flex items-center gap-1.5 rounded-full px-3 text-[12px] font-bold active:scale-95 ${s.didIntercede ? 'text-amber-300' : 'text-white/60'}`}>
                      <span aria-hidden>🙏</span>{s.didIntercede ? '已为此代祷' : '为此代祷'}{s.didIntercede && <Check size={11} />}
                    </button>
                    {s.intercessions > 0 && (
                      <span className="text-[12px] tabular-nums text-white/45">{s.intercessions} 人代祷</span>
                    )}
                  </div>
                  {reportFor === s.id && (
                    <div className="mt-2 rounded-xl p-2.5 bg-black/25">
                      <p className="text-[12px] mb-2 text-white/45">举报原因（管理员会看到内容摘要，不会看到匿名作者身份）</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(Object.keys(REPORT_REASON_LABEL) as ReportReason[]).map(rr => (
                          <button key={rr} onClick={() => { void report(s, rr); }}
                            className="min-h-[44px] text-[12px] rounded-full px-3 bg-white/10 text-white/80 active:scale-95">
                            {REPORT_REASON_LABEL[rr]}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          <p className="text-[12px] leading-relaxed mt-2 text-center text-white/35">
            {copy.note}
          </p>
        </>
      )}
    </section>
  );
};

export default FellowshipShareWall;
