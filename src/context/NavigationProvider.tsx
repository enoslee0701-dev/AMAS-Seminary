import { Dispatch, ReactNode, SetStateAction, createContext, useContext, useMemo } from 'react';
import { AuthResumeContext, TabKey } from '../types/app';
import type { AppOrchestrator, CommunityCourseFocus, CommunityInboxIntent } from './appOrchestrator';

export type NavigationContextValue = {
  activeTab: TabKey;
  selectedCourseId: string | null;
  selectedResourceId: string | null;
  communityCourseFocus: CommunityCourseFocus | null;
  communityInboxIntent: CommunityInboxIntent | null;
  setActiveTab: Dispatch<SetStateAction<TabKey>>;
  selectCourse: Dispatch<SetStateAction<string | null>>;
  selectResource: Dispatch<SetStateAction<string | null>>;
  openCourse: (courseId: string) => void;
  openResource: (resourceId: string) => void;
  openProfile: () => void;
  focusCommunityCourse: (
    courseId: string,
    options?: { mode?: CommunityCourseFocus['mode']; draft?: string },
  ) => void;
  requestCommunityInbox: (
    options?: {
      section?: CommunityInboxIntent['section'];
      conversationId?: string;
      notificationId?: string;
    },
  ) => void;
  resumeFrom: (context: AuthResumeContext | null) => void;
};

const NavigationContext = createContext<NavigationContextValue | null>(null);

export function useNavigation(): NavigationContextValue {
  const value = useContext(NavigationContext);
  if (!value) {
    throw new Error('useNavigation must be used inside <NavigationProvider>');
  }
  return value;
}

export function NavigationProviderBridge({
  orchestrator,
  children,
}: {
  orchestrator: AppOrchestrator;
  children: ReactNode;
}) {
  const value = useMemo<NavigationContextValue>(() => {
    // resumeFrom is a thin wrapper; the orchestrator owns the precise restore behavior via
    // the login path, but we still expose a manual entry point for any caller that needs it.
    const resumeFrom = (_context: AuthResumeContext | null) => {
      // The auth orchestrator restores resume context automatically after successful login.
      // This stub is kept for API shape stability.
    };

    return {
      activeTab: orchestrator.activeTab,
      selectedCourseId: orchestrator.selectedCourseId,
      selectedResourceId: orchestrator.selectedResourceId,
      communityCourseFocus: orchestrator.communityCourseFocus,
      communityInboxIntent: orchestrator.communityInboxIntent,
      setActiveTab: orchestrator.setActiveTab,
      selectCourse: orchestrator.setSelectedCourseId,
      selectResource: orchestrator.setSelectedResourceId,
      openCourse: orchestrator.openCourse,
      openResource: orchestrator.openResource,
      openProfile: orchestrator.openProfile,
      focusCommunityCourse: orchestrator.openCommunityForCourse,
      requestCommunityInbox: orchestrator.openCommunityInbox,
      resumeFrom,
    };
  }, [
    orchestrator.activeTab,
    orchestrator.selectedCourseId,
    orchestrator.selectedResourceId,
    orchestrator.communityCourseFocus,
    orchestrator.communityInboxIntent,
    orchestrator.setActiveTab,
    orchestrator.setSelectedCourseId,
    orchestrator.setSelectedResourceId,
    orchestrator.openCourse,
    orchestrator.openResource,
    orchestrator.openProfile,
    orchestrator.openCommunityForCourse,
    orchestrator.openCommunityInbox,
  ]);

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}
