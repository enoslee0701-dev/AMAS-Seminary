import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';

import { BottomNav } from './components/layout/BottomNav';
import { AuthGateway } from './features/auth/AuthGateway';
import { HomeView } from './features/home/HomeView';
import { CoursesView } from './features/courses/CoursesView';
import { CommunityView } from './features/community/CommunityView';
import { LibraryView } from './features/library/LibraryView';
import { ProfileView } from './features/profile/ProfileView';
import { GlobalSearch } from './features/search/GlobalSearch';
import { courses } from './data/mockData';
import { buildDisplayCourses } from './features/courses/courseState';
import { AppProviders } from './context/AppProviders';
import { useAuth } from './context/AuthProvider';
import { useSync } from './context/SyncProvider';
import { useDomain } from './context/DomainProvider';
import { useNavigation } from './context/NavigationProvider';

function AppShell() {
  const auth = useAuth();
  const sync = useSync();
  const domain = useDomain();
  const nav = useNavigation();
  const [searchOpen, setSearchOpen] = useState(false);

  const closeSearch = useCallback(() => setSearchOpen(false), []);

  // Cmd/Ctrl+K to open the global search overlay; "/" key when not in an input.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isCmdK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
      if (isCmdK) {
        event.preventDefault();
        setSearchOpen((value) => !value);
        return;
      }
      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const isEditable =
          !!target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable);
        if (!isEditable) {
          event.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const displayCourses = useMemo(
    () => buildDisplayCourses(courses, domain.courseRuntime, domain.libraryRuntime),
    [domain.courseRuntime, domain.libraryRuntime],
  );
  const communityUnreadCount = useMemo(
    () =>
      domain.conversations.reduce((sum, item) => sum + item.unread, 0) +
      domain.notifications.filter((item) => !item.read).length,
    [domain.conversations, domain.notifications],
  );

  const storageScopeKey = auth.session?.account ?? '';

  const tabContent: ReactNode = (() => {
    switch (nav.activeTab) {
      case 'home':
        return (
          <HomeView
            onOpenCourse={nav.openCourse}
            onOpenResource={nav.openResource}
            onOpenProfile={nav.openProfile}
            onOpenCommunityInbox={nav.requestCommunityInbox}
            onSwitchTab={nav.setActiveTab}
          />
        );
      case 'courses':
        return (
          <CoursesView
            storageScopeKey={storageScopeKey}
            runtimeRecord={domain.courseRuntime}
            libraryRuntimeRecord={domain.libraryRuntime}
            onUpdateRuntime={domain.updateCourseRuntime}
            onUpdateLibraryRuntime={domain.updateLibraryRuntime}
            runtimeSyncState={domain.courseSyncState}
            selectedCourseId={nav.selectedCourseId}
            onSelectCourse={nav.selectCourse}
            communityPosts={domain.posts}
            onOpenResource={nav.openResource}
            onOpenCommunityCourse={nav.focusCommunityCourse}
          />
        );
      case 'community':
        return (
          <CommunityView
            onOpenCourse={nav.openCourse}
            onOpenResource={nav.openResource}
            profile={domain.profile}
            storageScopeKey={storageScopeKey}
            courseFocus={nav.communityCourseFocus}
            inboxIntent={nav.communityInboxIntent}
            posts={domain.posts}
            onUpdatePosts={domain.updatePosts}
            conversations={domain.conversations}
            onUpdateConversations={domain.updateConversations}
            notifications={domain.notifications}
            onUpdateNotifications={domain.updateNotifications}
            chatMessages={domain.chatMessages}
            onUpdateChatMessages={domain.updateChatMessages}
            voiceRooms={domain.voiceRooms}
            onUpdateVoiceRooms={domain.updateVoiceRooms}
            workspaceMode={sync.gatewayMode}
            workspaceStatusTone={sync.workspaceStatus?.tone ?? null}
          />
        );
      case 'library':
        return (
          <LibraryView
            onSelectResource={nav.selectResource}
          />
        );
      case 'profile':
        return (
          <ProfileView
            profile={domain.profile}
            displayCourses={displayCourses}
            libraryRuntimeRecord={domain.libraryRuntime}
            onOpenCourse={nav.openCourse}
            onLogout={auth.logout}
          />
        );
      default:
        return null;
    }
  })();

  if (!sync.isReady) {
    return (
      <div className="app-shell app-shell--loading">
        <main className="app-main app-main--centered">
          <div className="app-loading">
            <span className="app-loading-spinner" aria-hidden="true" />
            <p>加载中...</p>
          </div>
        </main>
      </div>
    );
  }

  if (!auth.session) {
    return (
      <AuthGateway
        initialAccount={auth.resumeContext?.accountHint ?? domain.profile.email}
        resumeHint={sync.workspaceStatus?.tone === 'expired' ? auth.resumePrompt : null}
        onAuthenticate={auth.login}
        onSubmitProfessorApplication={auth.submitProfessorApplication}
        workspaceStatus={sync.workspaceStatus}
        workspaceSessionProbeStatus={sync.probeStatus}
        onRetryWorkspaceSync={sync.retryWorkspaceSync}
        onCheckWorkspaceSession={sync.runRemoteProbe}
        isRetryingWorkspaceSync={sync.isRetrying}
        isCheckingWorkspaceSession={sync.isChecking}
      />
    );
  }

  return (
    <div className="app-shell">
      <main className="app-main">{tabContent}</main>
      <button
        type="button"
        className="floating-search-button"
        onClick={() => setSearchOpen(true)}
        aria-label="搜索"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      </button>
      <BottomNav activeTab={nav.activeTab} onChange={nav.setActiveTab} badgeCounts={{ community: communityUnreadCount }} />
      <GlobalSearch open={searchOpen} onClose={closeSearch} />
    </div>
  );
}

function App() {
  return (
    <AppProviders>
      <AppShell />
    </AppProviders>
  );
}

export default App;
