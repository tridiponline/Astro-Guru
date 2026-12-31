import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const TICK_MS = 30_000;
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function emit() {
  now = Date.now();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = Date.now(); // React re-reads the snapshot after subscribing
    timer = setInterval(emit, TICK_MS);
  }
  // Refresh immediately when the app returns to the foreground.
  const sub = AppState.addEventListener('change', (s) => s === 'active' && emit());
  return () => {
    listeners.delete(listener);
    sub.remove();
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Current time, updated every 30 s and on return to the foreground. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now);
}
