'use client';

// First, so no schema is parsed before it (see the Content-Security-Policy in next.config.ts).
import '@astro-guru/domain/jitless';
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
    // Saves are debounced; write any pending change before the page goes away
    // (reload, tab close, app switch on mobile browsers).
    const flush = () => void store.getState().actions.flush();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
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
