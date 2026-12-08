import * as React from 'react';
import type { AccountClient } from '../../utilities/sync/accountClient';
import type { SyncEngine, SyncStatus } from '../../utilities/sync/syncEngine';

const SyncEngineContext = React.createContext<SyncEngine | null>(null);
const AccountClientContext = React.createContext<AccountClient | null>(null);

export interface SyncEngineProviderProps {
  engine: SyncEngine;
  accountClient: AccountClient;
  children: React.ReactNode;
}

export const SyncEngineProvider: React.FC<SyncEngineProviderProps> = ({
  engine,
  accountClient,
  children,
}) => {
  return (
    <SyncEngineContext value={engine}>
      <AccountClientContext value={accountClient}>
        {children}
      </AccountClientContext>
    </SyncEngineContext>
  );
};

/** Gives access to turning cloud sync on and off. Does not re-render. */
export function useSyncEngine(): SyncEngine {
  const engine = React.useContext(SyncEngineContext);
  if (!engine) {
    throw new Error('useSyncEngine must be used within a SyncEngineProvider');
  }
  return engine;
}

/** What cloud sync is doing. Re-renders when that changes. */
export function useSyncStatus(): SyncStatus {
  const engine = useSyncEngine();
  return React.useSyncExternalStore(engine.subscribe, engine.getStatus);
}

/** Signing in and out of the cloud. Does not re-render. */
export function useAccountClient(): AccountClient {
  const accountClient = React.useContext(AccountClientContext);
  if (!accountClient) {
    throw new Error(
      'useAccountClient must be used within a SyncEngineProvider',
    );
  }
  return accountClient;
}
