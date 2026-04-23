import { ReactNode, SetStateAction, createContext, useContext, useMemo } from 'react';
import {
  AppBackupPayload,
  AppDomainSnapshot,
  ChatMessageRecord,
  CommunityNotification,
  CommunityPostPreview,
  ConversationPreview,
  CourseRuntimeRecord,
  CourseRuntimeState,
  LibraryRuntimeRecord,
  LibraryRuntimeState,
  ProfileState,
  RuntimeSyncState,
  VoiceRoom,
} from '../types/app';
import type { AppOrchestrator } from './appOrchestrator';

export type DomainContextValue = {
  snapshot: AppDomainSnapshot;
  profile: ProfileState;
  courseRuntime: CourseRuntimeRecord;
  libraryRuntime: LibraryRuntimeRecord;
  posts: CommunityPostPreview[];
  conversations: ConversationPreview[];
  notifications: CommunityNotification[];
  chatMessages: ChatMessageRecord;
  voiceRooms: VoiceRoom[];
  courseSyncState: RuntimeSyncState | null;
  librarySyncState: RuntimeSyncState | null;
  replaceSnapshot: (next: AppDomainSnapshot) => void;
  updateProfile: (value: SetStateAction<ProfileState>) => Promise<void>;
  updateCourseRuntime: (
    courseId: string,
    updater: (current: CourseRuntimeState) => CourseRuntimeState,
  ) => void;
  updateLibraryRuntime: (
    resourceId: string,
    updater: (current: LibraryRuntimeState) => LibraryRuntimeState,
    source?: 'view' | 'favorite' | 'download' | 'restore',
  ) => void;
  updatePosts: (value: SetStateAction<CommunityPostPreview[]>) => void;
  updateConversations: (value: SetStateAction<ConversationPreview[]>) => void;
  updateNotifications: (value: SetStateAction<CommunityNotification[]>) => void;
  updateChatMessages: (value: SetStateAction<ChatMessageRecord>) => void;
  updateVoiceRooms: (value: SetStateAction<VoiceRoom[]>) => void;
  quickCompleteCourseTask: (courseId: string) => void;
  quickAdvanceLibraryTask: (resourceId: string) => void;
  markConversationRead: (conversationId: string) => void;
  markNotificationRead: (notificationId: string) => void;
  clearReminderTasks: () => void;
  restoreBackup: (payload: AppBackupPayload) => Promise<void>;
};

const DomainContext = createContext<DomainContextValue | null>(null);

export function useDomain(): DomainContextValue {
  const value = useContext(DomainContext);
  if (!value) {
    throw new Error('useDomain must be used inside <DomainProvider>');
  }
  return value;
}

export function DomainProviderBridge({
  orchestrator,
  children,
}: {
  orchestrator: AppOrchestrator;
  children: ReactNode;
}) {
  const value = useMemo<DomainContextValue>(
    () => ({
      snapshot: orchestrator.appDomain,
      profile: orchestrator.profile,
      courseRuntime: orchestrator.runtimeRecord,
      libraryRuntime: orchestrator.libraryRuntimeRecord,
      posts: orchestrator.posts,
      conversations: orchestrator.conversations,
      notifications: orchestrator.notifications,
      chatMessages: orchestrator.chatMessages,
      voiceRooms: orchestrator.voiceRooms,
      courseSyncState: orchestrator.courseSyncState,
      librarySyncState: orchestrator.librarySyncState,
      replaceSnapshot: orchestrator.setSnapshot,
      updateProfile: orchestrator.persistProfileUpdate,
      updateCourseRuntime: orchestrator.updateCourseRuntime,
      updateLibraryRuntime: orchestrator.updateLibraryRuntime,
      updatePosts: orchestrator.updatePosts,
      updateConversations: orchestrator.updateConversations,
      updateNotifications: orchestrator.updateNotifications,
      updateChatMessages: orchestrator.updateChatMessages,
      updateVoiceRooms: orchestrator.updateVoiceRooms,
      quickCompleteCourseTask: orchestrator.quickCompleteCourseTask,
      quickAdvanceLibraryTask: orchestrator.quickAdvanceLibraryTask,
      markConversationRead: orchestrator.markConversationRead,
      markNotificationRead: orchestrator.markNotificationRead,
      clearReminderTasks: orchestrator.clearReminderTasks,
      restoreBackup: orchestrator.restoreBackup,
    }),
    [
      orchestrator.appDomain,
      orchestrator.profile,
      orchestrator.runtimeRecord,
      orchestrator.libraryRuntimeRecord,
      orchestrator.posts,
      orchestrator.conversations,
      orchestrator.notifications,
      orchestrator.chatMessages,
      orchestrator.voiceRooms,
      orchestrator.courseSyncState,
      orchestrator.librarySyncState,
      orchestrator.setSnapshot,
      orchestrator.persistProfileUpdate,
      orchestrator.updateCourseRuntime,
      orchestrator.updateLibraryRuntime,
      orchestrator.updatePosts,
      orchestrator.updateConversations,
      orchestrator.updateNotifications,
      orchestrator.updateChatMessages,
      orchestrator.updateVoiceRooms,
      orchestrator.quickCompleteCourseTask,
      orchestrator.quickAdvanceLibraryTask,
      orchestrator.markConversationRead,
      orchestrator.markNotificationRead,
      orchestrator.clearReminderTasks,
      orchestrator.restoreBackup,
    ],
  );

  return <DomainContext.Provider value={value}>{children}</DomainContext.Provider>;
}
