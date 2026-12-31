'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { browserLocalStorage, createAppStore, MemoryStorage, type AppState, type AppStore } from '@astro-guru/domain';

/**
 * One app store per browser tab, persisted to localStorage (local-first).
 * Hydration happens after mount, so the prerendered shell never depends on
 * browser state or the current time.
 */
const StoreContext = createContext<AppStore | null>(null);

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createAppStore(browserLocalStorage() ?? new MemoryStorage()));
  useEffect(() => {
    if (!store.getState().hydrated) void store.getState().actions.hydrate();
  }, [store]);
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useAppStore<T>(selector: (s: AppState) => T): T {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useAppStore must be used inside AppStoreProvider');
  return useStore(store, selector);
}

export function useActions() {
  return useAppStore((s) => s.actions);
}
