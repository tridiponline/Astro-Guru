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
import {
  STORAGE_KEY,
  backUpDocument,
  deleteAllData,
  loadAppData,
  parseAppDocument,
  serializeAppDocument,
  type KeyValueStorage,
  type LoadStatus,
} from './storage';

/**
 * Framework-agnostic application store (zustand/vanilla). Web and mobile wrap
 * it with `useStore`. Every mutation is validated against the schemas and
 * saved to local storage (debounced).
 *
 * Several stores can share one storage (browser tabs). Each mutation is kept
 * as an operation until it is saved. Before writing, the store reads what is
 * stored; if another tab wrote since, the store replays its own pending
 * operations on top of that copy instead of writing its whole, older state.
 * An operation that no longer applies (say, editing a profile the other tab
 * removed) is dropped. Changes from other tabs arrive through
 * `KeyValueStorage.subscribe`; a deletion in another tab clears this one.
 * The read and the write are not atomic across tabs: two tabs saving within
 * the same few milliseconds can still lose one save.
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
  /**
   * Delete everything from this device, including backups. Works in
   * read-only mode too. Rejects if the storage fails; nothing is reported as
   * deleted then.
   */
  resetAll(): Promise<void>;
  /** Save now. Resolves true when every change is stored (never rejects; see `saveError`). */
  flush(): Promise<boolean>;
}

/** Stable codes for save problems (never document content). */
export type SaveErrorCode = 'write-failed';

export interface AppState extends AppData {
  hydrated: boolean;
  loadStatus: LoadStatus | null;
  /**
   * The stored document comes from a newer app version that this one must
   * not change (status "too-new"). Mutations throw `AppStoreReadOnlyError`;
   * only `resetAll` works. Apps ask the person to update.
   */
  readOnly: boolean;
  /** Set when the last save failed (changes are kept and retried); cleared by the next successful save. */
  saveError: SaveErrorCode | null;
  /** When this store last wrote the document (ISO), or null. */
  lastSavedAt: string | null;
  actions: AppActions;
}

export class AppStoreReadOnlyError extends Error {
  constructor() {
    super('The stored data was saved by a newer version of Astro Guru and cannot be changed here');
    this.name = 'AppStoreReadOnlyError';
  }
}

export interface AppStoreOptions {
  newId?: () => string;
  now?: () => Date;
  /** Debounce for writes in ms (default 250). Use 0 in tests. */
  saveDelayMs?: number;
  /** Waits before retrying a failed save; the last one repeats. Default [1000, 5000, 30000]; [] turns retries off. */
  retryDelaysMs?: number[];
}

function defaultId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The persisted document inside the store state (no actions or load flags). */
export function appDataOf(s: AppData): AppData {
  const d: AppData = {
    schemaVersion: s.schemaVersion,
    profiles: s.profiles,
    activeProfileId: s.activeProfileId,
    preferences: s.preferences,
    notificationRules: s.notificationRules,
    savedMuhurats: s.savedMuhurats,
  };
  if (s.minReaderVersion !== undefined) d.minReaderVersion = s.minReaderVersion;
  return d;
}
const dataOf = appDataOf;

/** State fields for a document; names every field so a shallow merge cannot keep stale ones. */
function stateOf(d: AppData): AppData {
  return { ...appDataOf(d), minReaderVersion: d.minReaderVersion };
}

type Op = (d: AppData) => AppData;

/** Apply operations in order; one that no longer applies is skipped. */
function replay(ops: readonly Op[], base: AppData): AppData {
  let d = base;
  for (const op of ops) {
    try {
      d = AppDataSchema.parse(op(d));
    } catch {
      // Conflicts with a change made elsewhere (e.g. the profile was removed).
    }
  }
  return d;
}

type Stored =
  | { kind: 'ok'; data: AppData; extras: Record<string, unknown> }
  | { kind: 'too-new' }
  | { kind: 'unreadable' };

function readStored(text: string | null): Stored {
  if (text === null) return { kind: 'ok', data: defaultAppData(), extras: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'unreadable' };
  }
  const r = parseAppDocument(parsed);
  if (r.ok) return { kind: 'ok', data: r.data, extras: r.extras };
  return r.reason === 'too-new' ? { kind: 'too-new' } : { kind: 'unreadable' };
}

export type AppStore = StoreApi<AppState>;

export function createAppStore(storage: KeyValueStorage, opts: AppStoreOptions = {}): AppStore {
  const newId = opts.newId ?? defaultId;
  const now = opts.now ?? (() => new Date());
  const delay = opts.saveDelayMs ?? 250;
  const retryDelays = opts.retryDelaysMs ?? [1000, 5000, 30_000];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Promise<void> = Promise.resolve();
  /** The stored text this store last read or wrote. */
  let base: string | null = null;
  /** `base` could not be read (status "recovered"): back it up again before overwriting it. */
  let baseUnreadable = false;
  /** Top-level fields of the stored document that this build does not know. */
  let extras: Record<string, unknown> = {};
  /** Mutations applied in memory but not yet stored, in order. */
  let queue: Op[] = [];
  let failures = 0;
  let unsubscribe: (() => void) | null = null;

  const store = createStore<AppState>()((set, get) => {
    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (ms === 0) {
        enqueueSave();
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        enqueueSave();
      }, ms);
    };
    const enqueueSave = () => {
      pending = pending.then(save, save);
      return pending;
    };

    const fail = () => {
      failures += 1;
      set({ saveError: 'write-failed' });
      if (retryDelays.length > 0 && queue.length > 0) {
        schedule(retryDelays[Math.min(failures, retryDelays.length) - 1]!);
      }
    };

    const becomeReadOnly = (text: string) => {
      if (timer) clearTimeout(timer);
      timer = null;
      queue = [];
      base = text;
      baseUnreadable = false;
      extras = {};
      set({ ...stateOf(defaultAppData()), readOnly: true, loadStatus: 'too-new', saveError: null });
    };

    const clearToDefaults = (loadStatus: LoadStatus) => {
      if (timer) clearTimeout(timer);
      timer = null;
      queue = [];
      base = null;
      baseUnreadable = false;
      extras = {};
      set({ ...stateOf(defaultAppData()), readOnly: false, loadStatus, saveError: null });
    };

    /** Never throws: failures are recorded in `saveError` and retried. */
    async function save(): Promise<void> {
      if (queue.length === 0 || get().readOnly) return;
      try {
        const stored = await storage.getItem(STORAGE_KEY);
        if (queue.length === 0 || get().readOnly) return;
        let doc: AppData;
        let docExtras = extras;
        let rebased = false;
        if (stored === base) {
          if (baseUnreadable && stored !== null) await backUpDocument(storage, stored, now());
          doc = dataOf(get());
        } else {
          // Another tab wrote (or deleted) since we last looked, and its change
          // has not reached us as an event yet.
          const other = readStored(stored);
          if (other.kind === 'too-new') {
            becomeReadOnly(stored!);
            return;
          }
          if (other.kind === 'unreadable') {
            await backUpDocument(storage, stored!, now());
            doc = dataOf(get());
          } else {
            doc = replay(queue, other.data);
            docExtras = other.extras;
            rebased = true;
          }
        }
        if (queue.length === 0 || get().readOnly) return;
        const count = queue.length;
        const text = serializeAppDocument(doc, docExtras);
        await storage.setItem(STORAGE_KEY, text);
        base = text;
        baseUnreadable = false;
        extras = docExtras;
        queue = queue.slice(count);
        failures = 0;
        const patch: Partial<AppState> = { saveError: null, lastSavedAt: now().toISOString() };
        if (rebased) Object.assign(patch, stateOf(replay(queue, doc)));
        set(patch);
      } catch {
        fail();
      }
    }

    const onExternalChange = (value: string | null) => {
      if (!get().hydrated || value === base) return;
      if (value === null) {
        // Deleted in another tab: drop everything here too, unsaved changes included.
        clearToDefaults('fresh');
        return;
      }
      const other = readStored(value);
      if (other.kind === 'too-new') {
        becomeReadOnly(value);
        return;
      }
      if (other.kind === 'unreadable') return; // the next save backs it up and replaces it
      base = value;
      baseUnreadable = false;
      extras = other.extras;
      set({ ...stateOf(replay(queue, other.data)), readOnly: false, loadStatus: get().loadStatus === 'too-new' ? 'loaded' : get().loadStatus });
    };

    const commit = (op: Op) => {
      const s = get();
      if (!s.hydrated) throw new Error('App store used before hydrate(); call actions.hydrate() first');
      if (s.readOnly) throw new AppStoreReadOnlyError();
      const next = AppDataSchema.parse(op(dataOf(s)));
      queue.push(op);
      set(stateOf(next));
      schedule(delay);
    };

    const actions: AppActions = {
      async hydrate() {
        const r = await loadAppData(storage, now);
        if (timer) clearTimeout(timer);
        timer = null;
        queue = [];
        base = r.stored;
        baseUnreadable = r.status === 'recovered';
        extras = r.extras;
        set({ ...stateOf(r.data), hydrated: true, loadStatus: r.status, readOnly: r.status === 'too-new', saveError: null });
        unsubscribe?.();
        unsubscribe = storage.subscribe?.(STORAGE_KEY, onExternalChange) ?? null;
        return r.status;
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
        commit((d) => ({ ...d, profiles: [...d.profiles, profile], activeProfileId: d.activeProfileId ?? profile.id }));
        return profile;
      },
      updateProfile(id, patch) {
        const stamp = now().toISOString();
        commit((d) => {
          if (!d.profiles.some((p) => p.id === id)) throw new Error(`No profile ${id}`);
          return { ...d, profiles: d.profiles.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: stamp } : p)) };
        });
      },
      removeProfile(id) {
        commit((d) => {
          const profiles = d.profiles.filter((p) => p.id !== id);
          const activeProfileId = d.activeProfileId === id ? (profiles[0]?.id ?? null) : d.activeProfileId;
          return { ...d, profiles, activeProfileId };
        });
      },
      setActiveProfile(id) {
        commit((d) => ({ ...d, activeProfileId: id }));
      },
      setPreferences(patch) {
        commit((d) => ({ ...d, preferences: PreferencesSchema.parse({ ...d.preferences, ...patch }) }));
      },
      upsertRule(rule) {
        const valid = NotificationRuleSchema.parse(rule);
        commit((d) => ({
          ...d,
          notificationRules: d.notificationRules.some((r) => r.id === valid.id)
            ? d.notificationRules.map((r) => (r.id === valid.id ? valid : r))
            : [...d.notificationRules, valid],
        }));
      },
      removeRule(id) {
        commit((d) => ({ ...d, notificationRules: d.notificationRules.filter((r) => r.id !== id) }));
      },
      saveMuhurat(item) {
        const valid = SavedMuhuratSchema.parse(item);
        commit((d) => ({
          ...d,
          savedMuhurats: d.savedMuhurats.some((m) => m.id === valid.id)
            ? d.savedMuhurats.map((m) => (m.id === valid.id ? valid : m))
            : [...d.savedMuhurats, valid],
        }));
      },
      removeMuhurat(id) {
        commit((d) => ({ ...d, savedMuhurats: d.savedMuhurats.filter((m) => m.id !== id) }));
      },
      replaceAll(data) {
        const valid = AppDataSchema.parse(data);
        commit(() => valid);
      },
      async resetAll() {
        if (timer) clearTimeout(timer);
        timer = null;
        queue = [];
        await pending;
        await deleteAllData(storage);
        clearToDefaults('fresh');
        set({ lastSavedAt: null });
      },
      async flush() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (queue.length > 0) enqueueSave();
        await pending;
        return queue.length === 0;
      },
    };

    return { ...defaultAppData(), hydrated: false, loadStatus: null, readOnly: false, saveError: null, lastSavedAt: null, actions };
  });

  return store;
}

/** The active profile, if any. */
export function selectActiveProfile(s: AppState): Profile | null {
  return s.profiles.find((p) => p.id === s.activeProfileId) ?? null;
}
