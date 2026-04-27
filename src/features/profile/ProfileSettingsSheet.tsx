import { FormEvent, useEffect, useRef, useState } from 'react';
import { useDomain } from '../../context/DomainProvider';
import { appGateway } from '../../services/appGateway';
import { ProfileState } from '../../types/app';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type SettingsTab = 'profile' | 'security' | 'account';

type ProfileSettingsSheetProps = {
  open: boolean;
  onClose: () => void;
  /** Logout callback supplied by ProfileView. Also reused after deleteAccount. */
  onLogout: () => void;
};

// Inline status banner inside each tab. We avoid a global toast system here so
// the sheet stays self-contained and the message clears alongside the tab.
type StatusBanner = { tone: 'success' | 'error'; message: string } | null;

// ---------------------------------------------------------------------------
// Tiny X icon — matches the lucide-style strokes used elsewhere in v2.
// ---------------------------------------------------------------------------

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path
      d="M6 6l12 12M18 6 6 18"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    />
  </svg>
);

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ProfileSettingsSheet({ open, onClose, onLogout }: ProfileSettingsSheetProps) {
  const domain = useDomain();
  const profile = domain.profile;

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');

  // 资料 tab — local mirror of the editable profile fields.
  const [profileDraft, setProfileDraft] = useState<ProfileState>(profile);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileBanner, setProfileBanner] = useState<StatusBanner>(null);

  // 安全 tab — three password fields plus inline validation.
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [securityBusy, setSecurityBusy] = useState(false);
  const [securityBanner, setSecurityBanner] = useState<StatusBanner>(null);

  // 账号 tab — staged delete confirmation.
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [accountBanner, setAccountBanner] = useState<StatusBanner>(null);

  // Single "is anything submitting right now" guard so backdrop / ESC / close
  // can't yank the sheet out from under an in-flight request.
  const isSubmitting = profileBusy || securityBusy || deleteBusy;

  // Reset transient form state every time the sheet opens. The server-backed
  // profile is the source of truth, so we re-seed the draft from it as well.
  useEffect(() => {
    if (open) {
      setActiveTab('profile');
      setProfileDraft(profile);
      setProfileBanner(null);
      setCurrentPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
      setSecurityBanner(null);
      setDeleteArmed(false);
      setDeleteConfirmText('');
      setAccountBanner(null);
    }
    // We intentionally only re-seed on open — re-seeding on every profile
    // change would clobber an in-progress edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ESC closes the sheet (unless mid-submit). Bound while open only.
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isSubmitting) return;
      onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, isSubmitting, onClose]);

  // Focus management — drop focus on the panel when opening so the next Tab
  // lands inside the sheet rather than back on the gear button.
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (open && panelRef.current) {
      panelRef.current.focus();
    }
  }, [open]);

  if (!open) return null;

  // -------------------------------------------------------------------------
  // 资料 tab handler
  // -------------------------------------------------------------------------
  const handleProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (profileBusy) return;
    setProfileBusy(true);
    setProfileBanner(null);
    try {
      // updateProfile preserves the role string (degree-derived) and persists
      // through the orchestrator, which queues the gateway round-trip.
      await domain.updateProfile((current) => ({
        ...current,
        name: profileDraft.name.trim() || current.name,
        email: profileDraft.email.trim(),
        bio: profileDraft.bio,
        location: profileDraft.location,
      }));
      setProfileBanner({ tone: 'success', message: '资料已更新' });
    } catch (error) {
      const message = error instanceof Error ? error.message : '保存失败，请稍后再试';
      setProfileBanner({ tone: 'error', message });
    } finally {
      setProfileBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // 安全 tab handler
  // -------------------------------------------------------------------------
  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (securityBusy) return;

    // Client-side gate before the round-trip — keeps the error close to the form.
    if (newPassword.length < 6) {
      setSecurityBanner({ tone: 'error', message: '新密码至少需要 6 个字符' });
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setSecurityBanner({ tone: 'error', message: '两次输入的新密码不匹配' });
      return;
    }

    setSecurityBusy(true);
    setSecurityBanner(null);
    try {
      await appGateway.auth.changePassword({ currentPassword, newPassword });
      setSecurityBanner({ tone: 'success', message: '密码已更新' });
      // Clear all fields so the sheet doesn't keep the secrets in DOM longer
      // than necessary.
      setCurrentPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
    } catch (error) {
      // Map the server's wire message ("Current password is incorrect.") to a
      // localized banner; everything else falls through to the raw string.
      const raw = error instanceof Error ? error.message : '更新失败，请稍后再试';
      const message = /current password is incorrect/i.test(raw) ? '原密码错误' : raw;
      setSecurityBanner({ tone: 'error', message });
    } finally {
      setSecurityBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // 账号 tab handlers
  // -------------------------------------------------------------------------
  const handleLogoutClick = () => {
    if (isSubmitting) return;
    onLogout();
    onClose();
  };

  const handleDeleteSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (deleteBusy) return;
    if (deleteConfirmText !== 'DELETE') return;

    setDeleteBusy(true);
    setAccountBanner(null);
    try {
      await appGateway.auth.deleteAccount('DELETE');
      // The server cleared the cookie; mirror the local-state side via the
      // existing logout flow (which clears app-domain state too).
      onLogout();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : '删除失败，请稍后再试';
      setAccountBanner({ tone: 'error', message });
      setDeleteBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  const handleBackdropClick = () => {
    if (isSubmitting) return;
    onClose();
  };

  const handleCloseClick = () => {
    if (isSubmitting) return;
    onClose();
  };

  return (
    <div
      className="profile-settings-backdrop"
      role="presentation"
      onClick={handleBackdropClick}
    >
      <div
        ref={panelRef}
        className="profile-settings-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="设置"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="profile-settings-head">
          <strong>设置</strong>
          <button
            type="button"
            className="profile-settings-close"
            aria-label="关闭设置"
            onClick={handleCloseClick}
            disabled={isSubmitting}
          >
            <CloseIcon />
          </button>
        </header>

        <nav className="profile-settings-tabs" role="tablist" aria-label="设置选项卡">
          {(
            [
              { id: 'profile', label: '资料' },
              { id: 'security', label: '安全' },
              { id: 'account', label: '账号' },
            ] as { id: SettingsTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`profile-settings-tab${activeTab === tab.id ? ' profile-settings-tab--active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activeTab === 'profile' && (
          <form className="profile-settings-form" onSubmit={handleProfileSubmit}>
            <label className="profile-settings-field">
              <span>显示名称</span>
              <input
                type="text"
                value={profileDraft.name}
                onChange={(event) => setProfileDraft({ ...profileDraft, name: event.target.value })}
                autoComplete="name"
              />
            </label>
            <label className="profile-settings-field">
              <span>邮箱</span>
              <input
                type="email"
                value={profileDraft.email}
                onChange={(event) => setProfileDraft({ ...profileDraft, email: event.target.value })}
                autoComplete="email"
              />
            </label>
            <label className="profile-settings-field">
              <span>所在地</span>
              <input
                type="text"
                value={profileDraft.location}
                onChange={(event) => setProfileDraft({ ...profileDraft, location: event.target.value })}
                autoComplete="address-level2"
              />
            </label>
            <label className="profile-settings-field">
              <span>个人简介</span>
              <textarea
                rows={3}
                value={profileDraft.bio}
                onChange={(event) => setProfileDraft({ ...profileDraft, bio: event.target.value })}
              />
            </label>

            {profileBanner && (
              <p className={`profile-settings-banner profile-settings-banner--${profileBanner.tone}`} role="status">
                {profileBanner.message}
              </p>
            )}

            <button type="submit" className="profile-settings-primary" disabled={profileBusy}>
              {profileBusy ? '保存中…' : '保存'}
            </button>
          </form>
        )}

        {activeTab === 'security' && (
          <form className="profile-settings-form" onSubmit={handlePasswordSubmit}>
            <label className="profile-settings-field">
              <span>原密码</span>
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <label className="profile-settings-field">
              <span>新密码</span>
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                minLength={6}
                required
              />
            </label>
            <label className="profile-settings-field">
              <span>确认新密码</span>
              <input
                type="password"
                value={newPasswordConfirm}
                onChange={(event) => setNewPasswordConfirm(event.target.value)}
                autoComplete="new-password"
                minLength={6}
                required
              />
            </label>

            {securityBanner && (
              <p className={`profile-settings-banner profile-settings-banner--${securityBanner.tone}`} role="status">
                {securityBanner.message}
              </p>
            )}

            <button type="submit" className="profile-settings-primary" disabled={securityBusy}>
              {securityBusy ? '更新中…' : '更新密码'}
            </button>
          </form>
        )}

        {activeTab === 'account' && (
          <div className="profile-settings-account">
            <button
              type="button"
              className="profile-settings-primary"
              onClick={handleLogoutClick}
              disabled={isSubmitting}
            >
              登出
            </button>

            <div className="profile-settings-danger-zone">
              {!deleteArmed ? (
                <button
                  type="button"
                  className="profile-settings-danger-toggle"
                  onClick={() => setDeleteArmed(true)}
                  disabled={isSubmitting}
                >
                  我要删除账号
                </button>
              ) : (
                <form className="profile-settings-danger-form" onSubmit={handleDeleteSubmit}>
                  <p className="profile-settings-danger-warning">
                    删除账号将永久清除你的所有数据，包括：学习进度、收藏、社区动态。此操作不可恢复。
                  </p>
                  <label className="profile-settings-field">
                    <span>为确认，请输入「DELETE」</span>
                    <input
                      type="text"
                      value={deleteConfirmText}
                      onChange={(event) => setDeleteConfirmText(event.target.value)}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                    />
                  </label>

                  {accountBanner && (
                    <p className={`profile-settings-banner profile-settings-banner--${accountBanner.tone}`} role="status">
                      {accountBanner.message}
                    </p>
                  )}

                  <div className="profile-settings-danger-actions">
                    <button
                      type="button"
                      className="profile-settings-secondary"
                      onClick={() => {
                        setDeleteArmed(false);
                        setDeleteConfirmText('');
                        setAccountBanner(null);
                      }}
                      disabled={deleteBusy}
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="profile-settings-danger-confirm"
                      disabled={deleteConfirmText !== 'DELETE' || deleteBusy}
                    >
                      {deleteBusy ? '删除中…' : '永久删除账号'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
