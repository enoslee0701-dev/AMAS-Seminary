import { ReactNode, useMemo } from 'react';

import { AppHeader } from './components/layout/AppHeader';
import { BottomNav } from './components/layout/BottomNav';
import { WorkspaceStatusBanner } from './components/common/WorkspaceStatusBanner';
import { AuthGateway } from './features/auth/AuthGateway';
import { HomeView } from './features/home/HomeView';
import { CoursesView } from './features/courses/CoursesView';
import { CommunityView } from './features/community/CommunityView';
import { LibraryView } from './features/library/LibraryView';
import { ProfileView } from './features/profile/ProfileView';
import {
  courses,
  rebuildMilestones,
  libraryResources,
} from './data/mockData';
import {
  buildDisplayCourses,
  getContinueLearningCourses,
  getLearningOverview,
} from './features/courses/courseState';
import { getLibraryOverview, getRecentViewedResources } from './features/library/libraryState';
import { createAppBackupPayload } from './services/appBackup';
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

  const displayCourses = useMemo(
    () => buildDisplayCourses(courses, domain.courseRuntime, domain.libraryRuntime),
    [domain.courseRuntime, domain.libraryRuntime],
  );
  const continueLearningCourses = useMemo(() => getContinueLearningCourses(displayCourses, 3), [displayCourses]);
  const learningOverview = useMemo(() => getLearningOverview(displayCourses), [displayCourses]);
  const recentViewedResources = useMemo(
    () => getRecentViewedResources(libraryResources, domain.libraryRuntime),
    [domain.libraryRuntime],
  );
  const libraryOverview = useMemo(() => getLibraryOverview(domain.libraryRuntime), [domain.libraryRuntime]);
  const communityUnreadCount = useMemo(
    () =>
      domain.conversations.reduce((sum, item) => sum + item.unread, 0) +
      domain.notifications.filter((item) => !item.read).length,
    [domain.conversations, domain.notifications],
  );

  const getBackupPayload = () => createAppBackupPayload(domain.snapshot);

  const storageScopeKey = auth.session?.account ?? '';

  const tabContent: ReactNode = (() => {
    switch (nav.activeTab) {
      case 'home':
        return (
          <HomeView
            profileName={domain.profile.name}
            storageScopeKey={storageScopeKey}
            displayCourses={displayCourses}
            continueLearningCourses={continueLearningCourses}
            learningOverview={learningOverview}
            recentViewedResources={recentViewedResources}
            libraryRuntimeRecord={domain.libraryRuntime}
            conversations={domain.conversations}
            notifications={domain.notifications}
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
            storageScopeKey={storageScopeKey}
            runtimeRecord={domain.libraryRuntime}
            displayCourses={displayCourses}
            onUpdateRuntime={domain.updateLibraryRuntime}
            runtimeSyncState={domain.librarySyncState}
            onOpenCourse={nav.openCourse}
            onOpenCommunityCourse={nav.focusCommunityCourse}
            communityPosts={domain.posts}
            selectedResourceId={nav.selectedResourceId}
            onSelectResource={nav.selectResource}
          />
        );
      case 'profile':
        return (
          <ProfileView
            profile={domain.profile}
            storageScopeKey={storageScopeKey}
            onUpdateProfile={domain.updateProfile}
            workspaceStatus={sync.workspaceStatus}
            workspaceSessionProbeStatus={sync.probeStatus}
            workspaceSessionProbeHistoryItems={sync.probeHistory}
            workspaceModeLabel={sync.gatewayMode === 'remote' ? '远端模式' : '本地模式'}
            workspaceReason={sync.gatewayReason}
            workspaceLastSyncedAt={sync.workspaceLastSyncedAt}
            workspacePendingSync={sync.hasPendingRemoteCoreSync || sync.hasPendingRemoteCommunitySync}
            pendingAuthReplayCount={auth.visiblePendingReplayCount}
            pendingAuthReplayItems={auth.pendingReplayItems}
            pendingAuthReplayHistoryItems={auth.pendingReplayHistoryItems}
            pendingAuthReplayStatus={auth.pendingReplayStatus}
            isReplayingPendingAuthQueue={auth.isReplayingPendingQueue}
            isCheckingWorkspaceSession={sync.isChecking}
            isRefreshingWorkspaceSession={sync.isRefreshing}
            onRetryWorkspaceSync={sync.retryWorkspaceSync}
            onCheckWorkspaceSession={sync.runRemoteProbe}
            onRefreshWorkspaceSession={sync.refreshSession}
            onClearWorkspaceSessionProbeHistory={sync.clearProbeHistory}
            onReplayPendingAuthQueue={auth.replayPendingQueue}
            onClearPendingAuthReplayQueue={auth.clearVisiblePendingReplayQueue}
            onRetryPendingAuthReplayHistoryItem={auth.retryPendingReplayHistoryItem}
            onClearSuccessfulPendingAuthReplayHistory={auth.clearSuccessfulPendingReplayHistory}
            onClearPendingAuthReplayHistory={auth.clearPendingReplayHistory}
            isRetryingWorkspaceSync={sync.isRetrying}
            displayCourses={displayCourses}
            libraryRuntimeRecord={domain.libraryRuntime}
            rebuildMilestones={rebuildMilestones}
            continueLearningCourses={continueLearningCourses}
            learningOverview={learningOverview}
            recentViewedResources={recentViewedResources}
            communityPosts={domain.posts}
            conversations={domain.conversations}
            notifications={domain.notifications}
            recentCommunityPosts={domain.posts.slice(0, 2)}
            libraryViewedCount={libraryOverview.viewedCount}
            libraryFavoriteCount={libraryOverview.favoriteCount}
            createBackupPayload={getBackupPayload}
            onRestoreBackup={domain.restoreBackup}
            onOpenCourse={nav.openCourse}
            onOpenResource={nav.openResource}
            onOpenCommunityCourse={nav.focusCommunityCourse}
            onOpenCommunityInbox={nav.requestCommunityInbox}
            onQuickCompleteCourseTask={domain.quickCompleteCourseTask}
            onQuickAdvanceLibraryTask={domain.quickAdvanceLibraryTask}
            onMarkConversationRead={domain.markConversationRead}
            onMarkNotificationRead={domain.markNotificationRead}
            onClearReminderTasks={domain.clearReminderTasks}
            onLogout={auth.logout}
          />
        );
      default:
        return null;
    }
  })();

  if (!sync.isReady) {
    return (
      <div className="app-shell">
        <AppHeader activeTab={nav.activeTab} />
        <main className="app-main">
          <section className="content-card">
            <p className="eyebrow">Workspace Sync</p>
            <h2>正在同步工作区</h2>
            <p className="hero-copy">正在通过统一服务层加载账号、课程、图书馆与个人资料状态。</p>
          </section>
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
      <AppHeader activeTab={nav.activeTab} />
      {sync.workspaceStatus && (
        <WorkspaceStatusBanner
          status={sync.workspaceStatus}
          onRetry={sync.retryWorkspaceSync}
          probeStatus={sync.probeStatus}
          onProbe={sync.runRemoteProbe}
          onRefresh={sync.refreshSession}
          isRetrying={sync.isRetrying}
          isProbing={sync.isChecking}
          isRefreshing={sync.isRefreshing}
        />
      )}
      <main className="app-main">{tabContent}</main>
      <BottomNav activeTab={nav.activeTab} onChange={nav.setActiveTab} badgeCounts={{ community: communityUnreadCount }} />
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
