import * as React from 'react';
import type { CategoryCatalog } from '../../utilities/categories';
import type { Store } from '../../utilities/store';
import type { Settings, Transaction } from '../../utilities/types';

const StoreContext = React.createContext<Store | null>(null);

export interface StoreProviderProps {
  store: Store;
  children: React.ReactNode;
}

export const StoreProvider: React.FC<StoreProviderProps> = ({
  store,
  children,
}) => {
  return <StoreContext value={store}>{children}</StoreContext>;
};

/** Gives access to the actions that change data. Does not re-render. */
export function useStore(): Store {
  const store = React.useContext(StoreContext);
  if (!store) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return store;
}

/** All transactions, newest first. Re-renders only when they change. */
export function useTransactions(): ReadonlyArray<Transaction> {
  const store = useStore();
  return React.useSyncExternalStore(
    store.subscribe,
    () => store.getState().transactions,
  );
}

/** Built-in and custom categories. Re-renders only when they change. */
export function useCategories(): CategoryCatalog {
  const store = useStore();
  return React.useSyncExternalStore(
    store.subscribe,
    () => store.getState().categories,
  );
}

/** Who is signed in to cloud sync, or null while it is off. */
export function useSyncUsername(): string | null {
  const store = useStore();
  return React.useSyncExternalStore(
    store.subscribe,
    () => store.getState().sync?.username ?? null,
  );
}

export function useSettings(): Settings {
  const store = useStore();
  return React.useSyncExternalStore(
    store.subscribe,
    () => store.getState().settings,
  );
}
