import { ReactNode } from 'react';
import { AuthProviderBridge } from './AuthProvider';
import { SyncProviderBridge } from './SyncProvider';
import { DomainProviderBridge } from './DomainProvider';
import { NavigationProviderBridge } from './NavigationProvider';
import { useAppOrchestrator } from './appOrchestrator';

export function AppProviders({ children }: { children: ReactNode }) {
  const orchestrator = useAppOrchestrator();

  return (
    <AuthProviderBridge orchestrator={orchestrator}>
      <SyncProviderBridge orchestrator={orchestrator}>
        <DomainProviderBridge orchestrator={orchestrator}>
          <NavigationProviderBridge orchestrator={orchestrator}>{children}</NavigationProviderBridge>
        </DomainProviderBridge>
      </SyncProviderBridge>
    </AuthProviderBridge>
  );
}
