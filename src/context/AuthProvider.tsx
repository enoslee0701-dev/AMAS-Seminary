import { ReactNode, createContext, useContext, useMemo } from 'react';
import {
  AuthResumeContext,
  AuthSession,
  PendingAuthReplay,
  PendingAuthReplayHistoryItem,
  RuntimeSyncState,
} from '../types/app';
import { ProfessorApplicationInput, ProfessorApplicationReceipt, StudentAuthInput } from '../services/appContracts';
import type { AppOrchestrator } from './appOrchestrator';

export type PendingAuthReplayItemSummary = {
  id: string;
  title: string;
  detail: string;
};

export type PendingAuthReplayHistorySummary = {
  id: string;
  outcome: PendingAuthReplayHistoryItem['outcome'];
  failureKind: PendingAuthReplayHistoryItem['failureKind'];
  trigger: PendingAuthReplayHistoryItem['trigger'];
  title: string;
  detail: string;
  message: string;
  processedAt: string;
  retryable: boolean;
};

export type AuthContextValue = {
  session: AuthSession | null;
  resumeContext: AuthResumeContext | null;
  resumePrompt: string | null;
  pendingReplayQueue: PendingAuthReplay[];
  visiblePendingReplayQueue: PendingAuthReplay[];
  visiblePendingReplayCount: number;
  pendingReplayItems: PendingAuthReplayItemSummary[];
  pendingReplayHistoryItems: PendingAuthReplayHistorySummary[];
  pendingReplayStatus: RuntimeSyncState | null;
  isReplayingPendingQueue: boolean;
  login: (input: StudentAuthInput) => Promise<void>;
  register: (input: StudentAuthInput) => Promise<void>;
  submitProfessorApplication: (input: ProfessorApplicationInput) => Promise<ProfessorApplicationReceipt>;
  logout: () => void;
  replayPendingQueue: () => void;
  retryPendingReplayHistoryItem: (historyId: string) => void;
  clearVisiblePendingReplayQueue: () => void;
  clearSuccessfulPendingReplayHistory: () => void;
  clearPendingReplayHistory: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}

export function AuthProviderBridge({
  orchestrator,
  children,
}: {
  orchestrator: AppOrchestrator;
  children: ReactNode;
}) {
  const value = useMemo<AuthContextValue>(
    () => ({
      session: orchestrator.authSession,
      resumeContext: orchestrator.authResumeContext,
      resumePrompt: orchestrator.authResumePrompt,
      pendingReplayQueue: orchestrator.pendingAuthReplayQueue,
      visiblePendingReplayQueue: orchestrator.visiblePendingAuthReplayQueue,
      visiblePendingReplayCount: orchestrator.visiblePendingAuthReplayCount,
      pendingReplayItems: orchestrator.pendingAuthReplayItems,
      pendingReplayHistoryItems: orchestrator.pendingAuthReplayHistoryItems,
      pendingReplayStatus: orchestrator.pendingAuthReplayStatus,
      isReplayingPendingQueue: orchestrator.isReplayingPendingAuthQueue,
      login: orchestrator.handleAuthenticate,
      register: orchestrator.handleAuthenticate,
      submitProfessorApplication: orchestrator.handleProfessorApplication,
      logout: orchestrator.handleLogout,
      replayPendingQueue: orchestrator.handleReplayPendingAuthQueue,
      retryPendingReplayHistoryItem: orchestrator.handleRetryPendingAuthReplayHistoryItem,
      clearVisiblePendingReplayQueue: orchestrator.clearVisiblePendingAuthReplayQueue,
      clearSuccessfulPendingReplayHistory: orchestrator.clearSuccessfulPendingAuthReplayHistory,
      clearPendingReplayHistory: orchestrator.clearPendingAuthReplayHistory,
    }),
    [
      orchestrator.authSession,
      orchestrator.authResumeContext,
      orchestrator.authResumePrompt,
      orchestrator.pendingAuthReplayQueue,
      orchestrator.visiblePendingAuthReplayQueue,
      orchestrator.visiblePendingAuthReplayCount,
      orchestrator.pendingAuthReplayItems,
      orchestrator.pendingAuthReplayHistoryItems,
      orchestrator.pendingAuthReplayStatus,
      orchestrator.isReplayingPendingAuthQueue,
      orchestrator.handleAuthenticate,
      orchestrator.handleProfessorApplication,
      orchestrator.handleLogout,
      orchestrator.handleReplayPendingAuthQueue,
      orchestrator.handleRetryPendingAuthReplayHistoryItem,
      orchestrator.clearVisiblePendingAuthReplayQueue,
      orchestrator.clearSuccessfulPendingAuthReplayHistory,
      orchestrator.clearPendingAuthReplayHistory,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
