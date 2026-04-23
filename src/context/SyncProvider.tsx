import { ReactNode, createContext, useContext, useMemo } from 'react';
import { WorkspaceSessionProbeHistoryItem, WorkspaceSessionProbeStatus, WorkspaceStatus } from '../types/app';
import { appGatewayInfo } from '../services/appGateway';
import type { AppOrchestrator } from './appOrchestrator';

export type SyncContextValue = {
  isReady: boolean;
  gatewayMode: typeof appGatewayInfo.mode;
  gatewayReason: string;
  workspaceStatus: WorkspaceStatus | null;
  workspaceLastSyncedAt: string | null;
  probeStatus: WorkspaceSessionProbeStatus | null;
  probeHistory: WorkspaceSessionProbeHistoryItem[];
  isRetrying: boolean;
  isChecking: boolean;
  isRefreshing: boolean;
  hasPendingRemoteCoreSync: boolean;
  hasPendingRemoteCommunitySync: boolean;
  retryWorkspaceSync: () => void;
  runRemoteProbe: () => void;
  refreshSession: () => void;
  clearProbeHistory: () => void;
};

const SyncContext = createContext<SyncContextValue | null>(null);

export function useSync(): SyncContextValue {
  const value = useContext(SyncContext);
  if (!value) {
    throw new Error('useSync must be used inside <SyncProvider>');
  }
  return value;
}

export function SyncProviderBridge({
  orchestrator,
  children,
}: {
  orchestrator: AppOrchestrator;
  children: ReactNode;
}) {
  const value = useMemo<SyncContextValue>(
    () => ({
      isReady: orchestrator.isSyncReady,
      gatewayMode: appGatewayInfo.mode,
      gatewayReason: appGatewayInfo.reason,
      workspaceStatus: orchestrator.workspaceStatus,
      workspaceLastSyncedAt: orchestrator.workspaceLastSyncedAt,
      probeStatus: orchestrator.workspaceSessionProbeStatus,
      probeHistory: orchestrator.visibleWorkspaceSessionProbeHistory,
      isRetrying: orchestrator.isRetryingWorkspaceSync,
      isChecking: orchestrator.isCheckingWorkspaceSession,
      isRefreshing: orchestrator.isRefreshingWorkspaceSession,
      hasPendingRemoteCoreSync: orchestrator.hasPendingRemoteCoreSync,
      hasPendingRemoteCommunitySync: orchestrator.hasPendingRemoteCommunitySync,
      retryWorkspaceSync: orchestrator.handleRetryWorkspaceSync,
      runRemoteProbe: orchestrator.handleCheckWorkspaceSession,
      refreshSession: orchestrator.handleRefreshWorkspaceSession,
      clearProbeHistory: orchestrator.clearWorkspaceSessionProbeHistory,
    }),
    [
      orchestrator.isSyncReady,
      orchestrator.workspaceStatus,
      orchestrator.workspaceLastSyncedAt,
      orchestrator.workspaceSessionProbeStatus,
      orchestrator.visibleWorkspaceSessionProbeHistory,
      orchestrator.isRetryingWorkspaceSync,
      orchestrator.isCheckingWorkspaceSession,
      orchestrator.isRefreshingWorkspaceSession,
      orchestrator.hasPendingRemoteCoreSync,
      orchestrator.hasPendingRemoteCommunitySync,
      orchestrator.handleRetryWorkspaceSync,
      orchestrator.handleCheckWorkspaceSession,
      orchestrator.handleRefreshWorkspaceSession,
      orchestrator.clearWorkspaceSessionProbeHistory,
    ],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
