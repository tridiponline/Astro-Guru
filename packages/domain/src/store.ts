import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  AppDataSchema,
  BirthDetailsSchema,
  NotificationRuleSchema,
  PreferencesSchema,
  SavedMuhuratSchema,
  defaultAppData,
  type AppData,
  type BirthDetails,
  type NotificationRule,
  type Preferences,
  type Profile,
  type SavedMuhurat,
} from './schemas';
import { deleteAllData, loadAppData, saveAppData, type KeyValueStorage, type LoadStatus } from './storage';

/**
 * Framework-agnostic application store (zustand/vanilla). Web and mobile wrap
 * it with `useStore`. Every mutation is validated against the schemas and the
 * whole document is written back to local storage (debounced).
 */

export interface AppActions {
  hydrate(): Promise<LoadStatus>;
  addProfile(input: { name: string; relation: Profile['relation']; birth: BirthDetails | null }): Profile;
  updateProfile(id: string, patch: Partial<Pick<Profile, 'name' | 'relation' | 'birth'>>): void;
  removeProfile(id: string): void;
  setActiveProfile(id: string | null): void;
  setPreferences(patch: Partial<Preferences>): void;
  upsertRule(rule: NotificationRule): void;
  removeRule(id: string): void;
  /** Add or replace a saved Muhurat window (matched by id). */
  saveMuhurat(item: SavedMuhurat): void;
  removeMuhurat(id: string): void;
  replaceAll(data: AppData): void;
  resetAll(): Promise<void>;
  flush(): Promise<void>;
}

export interface AppState extends AppData {
  hydrated: boolean;
  loadStatus: LoadStatus | null;
  actions: AppActions;
}

export interface AppStoreOptions {
  newId?: () => string;
  now?: () => Date;
  /** Debounce for writes in ms (default 250). Use 0 in tests. */
  saveDelayMs?: number;
}

function defaultId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The persisted document inside the store state (no actions or load flags). */
export function appDataOf(s: AppData): AppData {
  return {
    schemaVersion: s.schemaVersion,
    profiles: s.profiles,
    activeProfileId: s.activeProfileId,
    preferences: s.preferences,
    notificationRules: s.notificationRules,
    savedMuhurats: s.savedMuhurats,
  };
}
const dataOf = appDataOf;

export type AppStore = StoreApi<AppState>;

export function createAppStore(storage: KeyValueStorage, opts: AppStoreOptions = {}): AppStore {
  const newId = opts.newId ?? defaultId;
  const now = opts.now ?? (() => new Date());
  const delay = opts.saveDelayMs ?? 250;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Promise<void> = Promise.resolve();

  const store = createStore<AppState>()((set, get) => {
    const commit = (next: AppData) => {
      if (!get().hydrated) throw new Error('App store used before hydrate(); call actions.hydrate() first');
      const valid = AppDataSchema.parse(next);
      set({ ...valid });
      schedule();
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      if (delay === 0) {
        pending = pending.then(() => saveAppData(storage, dataOf(get())));
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        pending = pending.then(() => saveAppData(storage, dataOf(get())));
      }, delay);
    };

    const actions: AppActions = {
      async hydrate() {
        const { data, status } = await loadAppData(storage, now);
        set({ ...data, hydrated: true, loadStatus: status });
        return status;
      },
      addProfile(input) {
        const stamp = now().toISOString();
        const profile: Profile = {
          id: newId(),
          name: input.name.trim(),
          relation: input.relation,
          birth: input.birth === null ? null : BirthDetailsSchema.parse(input.birth),
          createdAt: stamp,
          updatedAt: stamp,
        };
        const s = dataOf(get());
        commit({ ...s, profiles: [...s.profiles, profile], activeProfileId: s.activeProfileId ?? profile.id });
        return profile;
      },
      updateProfile(id, patch) {
        const s = dataOf(get());
        if (!s.profiles.some((p) => p.id === id)) throw new Error(`No profile ${id}`);
        commit({
          ...s,
          profiles: s.profiles.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: now().toISOString() } : p)),
        });
      },
      removeProfile(id) {
        const s = dataOf(get());
        const profiles = s.profiles.filter((p) => p.id !== id);
        const activeProfileId = s.activeProfileId === id ? (profiles[0]?.id ?? null) : s.activeProfileId;
        commit({ ...s, profiles, activeProfileId });
      },
      setActiveProfile(id) {
        commit({ ...dataOf(get()), activeProfileId: id });
      },
      setPreferences(patch) {
        const s = dataOf(get());
        commit({ ...s, preferences: PreferencesSchema.parse({ ...s.preferences, ...patch }) });
      },
      upsertRule(rule) {
        const valid = NotificationRuleSchema.parse(rule);
        const s = dataOf(get());
        const exists = s.notificationRules.some((r) => r.id === valid.id);
        commit({
          ...s,
          notificationRules: exists ? s.notificationRules.map((r) => (r.id === valid.id ? valid : r)) : [...s.notificationRules, valid],
        });
      },
      removeRule(id) {
        const s = dataOf(get());
        commit({ ...s, notificationRules: s.notificationRules.filter((r) => r.id !== id) });
      },
      saveMuhurat(item) {
        const valid = SavedMuhuratSchema.parse(item);
        const s = dataOf(get());
        const exists = s.savedMuhurats.some((m) => m.id === valid.id);
        commit({
          ...s,
          savedMuhurats: exists ? s.savedMuhurats.map((m) => (m.id === valid.id ? valid : m)) : [...s.savedMuhurats, valid],
        });
      },
      removeMuhurat(id) {
        const s = dataOf(get());
        commit({ ...s, savedMuhurats: s.savedMuhurats.filter((m) => m.id !== id) });
      },
      replaceAll(data) {
        commit(data);
      },
      async resetAll() {
        if (timer) clearTimeout(timer);
        timer = null;
        await pending;
        await deleteAllData(storage);
        set({ ...defaultAppData() });
      },
      async flush() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
          pending = pending.then(() => saveAppData(storage, dataOf(get())));
        }
        await pending;
      },
    };

    return { ...defaultAppData(), hydrated: false, loadStatus: null, actions };
  });

  return store;
}

/** The active profile, if any. */
export function selectActiveProfile(s: AppState): Profile | null {
  return s.profiles.find((p) => p.id === s.activeProfileId) ?? null;
}
