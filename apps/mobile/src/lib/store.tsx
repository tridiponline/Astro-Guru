import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState as RNAppState } from 'react-native';
import { useStore } from 'zustand';
import { createAppStore, type AppState, type AppStore } from '@astro-guru/domain';
import { deviceStorage } from './storage';

/**
 * One local-first app store, persisted on the device. Pending (debounced)
 * saves are flushed when the app goes to the background.
 */
const StoreContext = createContext<AppStore | null>(null);

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createAppStore(deviceStorage));
  useEffect(() => {
    if (!store.getState().hydrated) void store.getState().actions.hydrate();
    const sub = RNAppState.addEventListener('change', (state) => {
      if (state !== 'active') void store.getState().actions.flush();
    });
    return () => sub.remove();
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
