import { useCallback, useEffect, useMemo, useState } from 'react';
import { appGateway } from '../../services/appGateway';
import type {
  CreatePrayerInput,
  PrayerRequest,
  PrayerStatus,
} from '../../services/appContracts';
import { Avatar, PrayingHandsIcon } from './communityVisuals';

// Suggested topic chips. The user can also type a custom topic in the small
// input below the chip row (kept under 30 chars to match the server schema).
const SUGGESTED_TOPICS: string[] = ['个人成长', '健康', '家庭', '服事', '学业', '其他'];
const MAX_TITLE = 100;
const MAX_BODY = 2000;
const MAX_TOPIC = 30;

type StatusFilter = 'open' | 'answered';

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diff = Date.now() - ts;
  const min = Math.round(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.round(hr / 24);
  if (day < 30) return `${day} 天前`;
  const month = Math.round(day / 30);
  if (month < 12) return `${month} 个月前`;
  return `${Math.round(month / 12)} 年前`;
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="M12 21s-7-4.5-9.5-9.2A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 5.8C19 16.5 12 21 12 21Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PrayerBoard() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [items, setItems] = useState<PrayerRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState<{ topic: string; customTopic: string; title: string; body: string; anonymous: boolean }>(
    { topic: SUGGESTED_TOPICS[0], customTopic: '', title: '', body: '', anonymous: false },
  );
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async (status: PrayerStatus) => {
    setLoading(true);
    setError(null);
    try {
      const next = await appGateway.prayer.list(status);
      setItems(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载代祷事项失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh(statusFilter);
  }, [refresh, statusFilter]);

  const resolvedTopic = useMemo(() => {
    const custom = draft.customTopic.trim();
    return custom ? custom : draft.topic;
  }, [draft.customTopic, draft.topic]);

  const draftValid = useMemo(() => {
    if (!resolvedTopic || resolvedTopic.length > MAX_TOPIC) return false;
    if (draft.title.trim().length === 0 || draft.title.length > MAX_TITLE) return false;
    if (draft.body.trim().length === 0 || draft.body.length > MAX_BODY) return false;
    return true;
  }, [resolvedTopic, draft.title, draft.body]);

  async function handleSubmitDraft() {
    if (!draftValid || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload: CreatePrayerInput = {
        topic: resolvedTopic,
        title: draft.title.trim(),
        body: draft.body.trim(),
        anonymous: draft.anonymous,
      };
      const created = await appGateway.prayer.create(payload);
      // Local push so the UI is responsive even if the server later sorts a
      // different order — the next refetch will reconcile.
      if (statusFilter === 'open') {
        setItems((current) => [created, ...current]);
      }
      setDraft({ topic: SUGGESTED_TOPICS[0], customTopic: '', title: '', body: '', anonymous: false });
      setComposerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交代祷事项失败');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTogglePray(item: PrayerRequest) {
    if (busyId) return;
    setBusyId(item.id);
    setError(null);
    try {
      const result = item.currentUserPrayed
        ? await appGateway.prayer.unintercede(item.id)
        : await appGateway.prayer.intercede(item.id);
      setItems((current) =>
        current.map((row) =>
          row.id === item.id
            ? { ...row, intercessionCount: result.intercessionCount, currentUserPrayed: result.currentUserPrayed }
            : row,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新代祷状态失败');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleAnswered(item: PrayerRequest) {
    if (busyId) return;
    setBusyId(item.id);
    setError(null);
    try {
      const next = item.status === 'answered' ? false : true;
      await appGateway.prayer.setAnswered(item.id, next);
      // After a status flip the item belongs in the other tab — drop it
      // locally and let the next switch refetch fill it back in.
      setItems((current) => current.filter((row) => row.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新状态失败');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: PrayerRequest) {
    if (busyId) return;
    if (!confirm('确认删除这条代祷事项？此操作不可撤销。')) return;
    setBusyId(item.id);
    setError(null);
    try {
      await appGateway.prayer.delete(item.id);
      setItems((current) => current.filter((row) => row.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="prayer-v2-board" aria-label="代祷事项">
      <header className="prayer-v2-board-head">
        <button
          type="button"
          className="prayer-v2-compose-btn"
          onClick={() => setComposerOpen((open) => !open)}
          aria-expanded={composerOpen}
        >
          <span aria-hidden="true">＋</span> 提交代祷事项
        </button>
        <div className="prayer-v2-status-tabs" role="tablist">
          {(['open', 'answered'] as StatusFilter[]).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab}
              className={`prayer-v2-status-tab ${statusFilter === tab ? 'prayer-v2-status-tab--active' : ''}`}
              onClick={() => setStatusFilter(tab)}
            >
              {tab === 'open' ? '进行中' : '已蒙应允'}
            </button>
          ))}
        </div>
      </header>

      {composerOpen && (
        <form
          className="prayer-v2-form"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmitDraft();
          }}
        >
          <div className="prayer-v2-topic-chips" role="group" aria-label="选择主题">
            {SUGGESTED_TOPICS.map((topic) => (
              <button
                key={topic}
                type="button"
                className={`prayer-v2-topic-chip ${draft.topic === topic && !draft.customTopic ? 'prayer-v2-topic-chip--active' : ''}`}
                onClick={() => setDraft((d) => ({ ...d, topic, customTopic: '' }))}
              >
                {topic}
              </button>
            ))}
          </div>
          <input
            className="prayer-v2-topic-input"
            type="text"
            placeholder="或自定义主题（最多 30 字）"
            maxLength={MAX_TOPIC}
            value={draft.customTopic}
            onChange={(event) => setDraft((d) => ({ ...d, customTopic: event.target.value }))}
            aria-label="自定义主题"
          />
          <input
            className="prayer-v2-title-input"
            type="text"
            placeholder="一句话标题"
            maxLength={MAX_TITLE}
            value={draft.title}
            onChange={(event) => setDraft((d) => ({ ...d, title: event.target.value }))}
            aria-label="代祷标题"
            required
          />
          <textarea
            className="prayer-v2-textarea"
            rows={4}
            placeholder="请描述这件代祷事项，让弟兄姊妹一同记念。"
            maxLength={MAX_BODY}
            value={draft.body}
            onChange={(event) => setDraft((d) => ({ ...d, body: event.target.value }))}
            aria-label="代祷正文"
            required
          />
          <label className="prayer-v2-anon-row">
            <input
              type="checkbox"
              checked={draft.anonymous}
              onChange={(event) => setDraft((d) => ({ ...d, anonymous: event.target.checked }))}
            />
            <span>匿名发布</span>
          </label>
          <div className="prayer-v2-form-actions">
            <button
              type="button"
              className="prayer-v2-cancel-btn"
              onClick={() => setComposerOpen(false)}
            >
              取消
            </button>
            <button type="submit" className="prayer-v2-submit-btn" disabled={!draftValid || submitting}>
              {submitting ? '提交中…' : '提交'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="prayer-v2-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="prayer-v2-empty" aria-busy="true">
          <strong>加载中…</strong>
          <span>正在拉取最新的代祷事项</span>
        </div>
      ) : items.length === 0 ? (
        <div className="prayer-v2-empty">
          <div className="prayer-v2-empty-icon" aria-hidden="true"><PrayingHandsIcon /></div>
          <strong>暂无代祷事项</strong>
          <span>成为第一个发起代祷的人，让团契一同守望。</span>
          <button
            type="button"
            className="prayer-v2-empty-cta"
            onClick={() => setComposerOpen(true)}
          >
            提交一条代祷事项
          </button>
        </div>
      ) : (
        <ul className="prayer-v2-list">
          {items.map((item) => {
            const answered = item.status === 'answered';
            return (
              <li
                key={item.id}
                className={`prayer-v2-card ${answered ? 'prayer-v2-card--answered' : ''}`}
              >
                <header className="prayer-v2-card-head">
                  <span className="prayer-v2-topic-chip prayer-v2-topic-chip--readonly">{item.topic}</span>
                  <span className="prayer-v2-author">
                    <Avatar name={item.authorName} size={24} />
                    <span className="prayer-v2-author-name">{item.authorName}</span>
                  </span>
                  <span className="prayer-v2-time">{formatRelativeTime(item.createdAt)}</span>
                  {answered && <span className="prayer-v2-answered-badge">已蒙应允</span>}
                </header>
                <h3 className="prayer-v2-title">{item.title}</h3>
                <p className="prayer-v2-body">{item.body}</p>
                <footer className="prayer-v2-actions">
                  <button
                    type="button"
                    className={`prayer-v2-pray-btn ${item.currentUserPrayed ? 'prayer-v2-pray-btn--active' : ''}`}
                    onClick={() => handleTogglePray(item)}
                    disabled={busyId === item.id}
                    aria-pressed={item.currentUserPrayed}
                  >
                    <HeartIcon filled={item.currentUserPrayed} />
                    我已代祷 ({item.intercessionCount})
                  </button>
                  {item.isAuthor && (
                    <span className="prayer-v2-author-actions">
                      <button
                        type="button"
                        className="prayer-v2-secondary-btn"
                        onClick={() => handleToggleAnswered(item)}
                        disabled={busyId === item.id}
                      >
                        {answered ? '重新打开' : '标记蒙应允'}
                      </button>
                      <button
                        type="button"
                        className="prayer-v2-link-danger"
                        onClick={() => handleDelete(item)}
                        disabled={busyId === item.id}
                      >
                        删除
                      </button>
                    </span>
                  )}
                </footer>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
