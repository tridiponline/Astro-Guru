import { APP_DATA_VERSION, AppDataSchema, defaultAppData, type AppData } from './schemas';

/**
 * Local-first persistence. All user data (profiles, birth details,
 * preferences, notification rules, saved Muhurats) lives in one versioned
 * JSON document in a key-value store supplied by the platform:
 *   - web: window.localStorage (see `browserLocalStorage`)
 *   - mobile: expo-sqlite's localStorage polyfill (apps/mobile/src/lib/storage.ts)
 *   - tests: `MemoryStorage`
 * Nothing leaves the device unless the user signs in and enables sync.
 */

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem(key: string): Promise<void> | void;
  /** Every key in the store. Lets "delete all" find keys it did not write itself. */
  keys?(): Promise<string[]> | string[];
  /**
   * Call `onChange` when another tab or window changes `key` (web: the
   * `storage` event; `null` means removed). Returns an unsubscribe function.
   */
  subscribe?(key: string, onChange: (value: string | null) => void): () => void;
}

/** Every key this app stores starts with this. */
export const KEY_PREFIX = 'astro-guru:';
export const STORAGE_KEY = 'astro-guru:data';
/** Up to `MAX_BACKUPS` copies of documents this build could not read. */
export const BACKUPS_KEY = 'astro-guru:backups';
/** Older builds wrote one backup key per recovery; "delete all" still removes them. */
export const CORRUPT_BACKUP_PREFIX = 'astro-guru:corrupt:';
export const MAX_BACKUPS = 3;

export class MemoryStorage implements KeyValueStorage {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  keys(): string[] {
    return [...this.map.keys()];
  }
}

interface StorageEventLike {
  key: string | null;
  newValue: string | null;
  storageArea: unknown;
}
interface EventTargetLike {
  addEventListener?(type: 'storage', listener: (e: StorageEventLike) => void): void;
  removeEventListener?(type: 'storage', listener: (e: StorageEventLike) => void): void;
}

/**
 * window.localStorage when available (browser, or the expo-sqlite polyfill
 * on iOS and Android), otherwise null. Adds key listing and, in a browser,
 * change notifications from other tabs.
 */
export function browserLocalStorage(): KeyValueStorage | null {
  let ls: Storage;
  try {
    const found = (globalThis as { localStorage?: Storage }).localStorage;
    if (!found) return null;
    const probe = '__astro_guru_probe__';
    found.setItem(probe, '1');
    found.removeItem(probe);
    ls = found;
  } catch {
    return null; // private mode / disabled storage
  }
  const target = globalThis as EventTargetLike;
  return {
    getItem: (key) => ls.getItem(key),
    setItem: (key, value) => ls.setItem(key, value),
    removeItem: (key) => ls.removeItem(key),
    keys() {
      const out: string[] = [];
      for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i);
        if (k !== null) out.push(k);
      }
      return out;
    },
    subscribe(key, onChange) {
      if (!target.addEventListener || !target.removeEventListener) return () => {};
      const listener = (e: StorageEventLike) => {
        if (e.storageArea !== ls) return;
        // key null: another tab called localStorage.clear().
        if (e.key === null) onChange(null);
        else if (e.key === key) onChange(e.newValue);
      };
      target.addEventListener('storage', listener);
      return () => target.removeEventListener?.('storage', listener);
    },
  };
}

/**
 * Migrations from older document versions. Each entry upgrades version n to
 * n + 1. Version 1 is the first release, so the list is empty; add entries
 * here (never edit old ones) when AppDataSchema changes shape, and follow the
 * compatibility rules above `AppDataSchema`.
 */
type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;
const MIGRATIONS: Record<number, Migration> = {};

function migrate(doc: Record<string, unknown>): { doc: Record<string, unknown>; migrated: boolean } {
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 0;
  let migrated = false;
  while (version < APP_DATA_VERSION && MIGRATIONS[version]) {
    doc = MIGRATIONS[version]!(doc);
    version += 1;
    doc.schemaVersion = version;
    migrated = true;
  }
  return { doc, migrated };
}

/** Top-level fields this build knows. Anything else is kept as `extras`. */
const KNOWN_FIELDS = new Set(Object.keys(AppDataSchema.shape));

export type AppDocumentResult =
  | { ok: true; data: AppData; extras: Record<string, unknown>; migrated: boolean }
  | { ok: false; reason: 'too-new'; schemaVersion: number; minReaderVersion: number }
  | { ok: false; reason: 'invalid'; issues: DocumentIssue[] };

export interface DocumentIssue {
  path: string;
  message: string;
}

/**
 * Read an app document from any source (device storage, an export, the sync
 * server): upgrade it, refuse one this build must not open, validate it, and
 * separate the top-level fields this build does not know (`extras`) so they
 * can be written back with `appDocument`.
 */
export function parseAppDocument(input: unknown): AppDocumentResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, reason: 'invalid', issues: [{ path: '', message: 'The document is not an object' }] };
  }
  const raw = input as Record<string, unknown>;
  const schemaVersion = raw.schemaVersion;
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 1) {
    return { ok: false, reason: 'invalid', issues: [{ path: 'schemaVersion', message: 'Expected a whole number from 1' }] };
  }
  const minReaderVersion = typeof raw.minReaderVersion === 'number' ? raw.minReaderVersion : 1;
  if (minReaderVersion > APP_DATA_VERSION) return { ok: false, reason: 'too-new', schemaVersion, minReaderVersion };

  const { doc, migrated } = migrate({ ...raw });
  const result = AppDataSchema.safeParse(doc);
  if (!result.success) {
    // A newer build's document that this one cannot validate (say, a longer
    // name limit) is not damaged: treat it as too new, so it is never overwritten.
    if (schemaVersion > APP_DATA_VERSION) return { ok: false, reason: 'too-new', schemaVersion, minReaderVersion };
    return { ok: false, reason: 'invalid', issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
  }
  const extras: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) if (!KNOWN_FIELDS.has(k) && k !== '__proto__') extras[k] = v;
  return { ok: true, data: result.data, extras, migrated };
}

/** The document to store or send: the data plus the fields this build did not know. */
export function appDocument(data: AppData, extras: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...extras, ...AppDataSchema.parse(data) };
}

/** What `saveAppData` writes for this document (so callers can recognise their own write). */
export function serializeAppDocument(data: AppData, extras: Record<string, unknown> = {}): string {
  return JSON.stringify(appDocument(data, extras));
}

export type LoadStatus = 'fresh' | 'loaded' | 'migrated' | 'recovered' | 'too-new';

export interface LoadResult {
  data: AppData;
  extras: Record<string, unknown>;
  status: LoadStatus;
  /** The text now stored under STORAGE_KEY (null: nothing stored). */
  stored: string | null;
}

/**
 * Load and validate the stored document.
 * - Unreadable or invalid data is never silently discarded: it is copied to
 *   the backups (at most `MAX_BACKUPS`, no duplicates) and the app starts
 *   from defaults (status "recovered"). The unreadable text stays in place
 *   until the next save.
 * - A document from a newer build that this one must not open (see
 *   `AppDataSchema`) is left untouched: status "too-new", defaults in memory.
 */
export async function loadAppData(storage: KeyValueStorage, now: () => Date = () => new Date()): Promise<LoadResult> {
  const raw = await storage.getItem(STORAGE_KEY);
  if (raw === null) return { data: defaultAppData(), extras: {}, status: 'fresh', stored: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  const result = parseAppDocument(parsed);
  if (result.ok) {
    if (!result.migrated) return { data: result.data, extras: result.extras, status: 'loaded', stored: raw };
    const stored = await saveAppData(storage, result.data, result.extras);
    return { data: result.data, extras: result.extras, status: 'migrated', stored };
  }
  if (result.reason === 'too-new') return { data: defaultAppData(), extras: {}, status: 'too-new', stored: raw };
  try {
    await backUpDocument(storage, raw, now());
  } catch {
    // Storage is failing (for example full). Starting from defaults is still
    // safe: the unreadable text stays under STORAGE_KEY, and the app store
    // backs it up again before its first save overwrites it.
  }
  return { data: defaultAppData(), extras: {}, status: 'recovered', stored: raw };
}

/** Validate and store the document. Returns the text written. */
export async function saveAppData(storage: KeyValueStorage, data: AppData, extras: Record<string, unknown> = {}): Promise<string> {
  const text = serializeAppDocument(data, extras);
  await storage.setItem(STORAGE_KEY, text);
  return text;
}

export interface DocumentBackup {
  savedAt: string;
  /** The stored text exactly as found. */
  document: string;
}

/** Backups of documents this build could not read, oldest first. */
export async function listBackups(storage: KeyValueStorage): Promise<DocumentBackup[]> {
  const raw = await storage.getItem(BACKUPS_KEY);
  if (raw === null) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(
      (b): b is DocumentBackup => typeof b === 'object' && b !== null && typeof b.savedAt === 'string' && typeof b.document === 'string',
    );
  } catch {
    return [];
  }
}

/** Keep a copy of `text`, unless it is already backed up; the oldest copy goes past `MAX_BACKUPS`. */
export async function backUpDocument(storage: KeyValueStorage, text: string, at: Date): Promise<void> {
  const list = await listBackups(storage);
  if (list.some((b) => b.document === text)) return;
  const next = [...list, { savedAt: at.toISOString(), document: text }].slice(-MAX_BACKUPS);
  await storage.setItem(BACKUPS_KEY, JSON.stringify(next));
}

/**
 * Remove all of the user's data from this device: the document, its
 * backups, backups written by older builds and any other `astro-guru:` key
 * (when the storage can list keys), plus `extraKeys`. The document goes
 * last, so an interrupted deletion never leaves backups without it.
 */
export async function deleteAllData(storage: KeyValueStorage, extraKeys: string[] = []): Promise<void> {
  const keys = new Set<string>([BACKUPS_KEY, ...extraKeys]);
  // If the keys cannot be listed, still delete the ones we know, then report the failure.
  let listFailure: { error: unknown } | null = null;
  if (storage.keys) {
    try {
      for (const k of await storage.keys()) if (k.startsWith(KEY_PREFIX)) keys.add(k);
    } catch (error) {
      listFailure = { error };
    }
  }
  keys.delete(STORAGE_KEY);
  for (const k of keys) await storage.removeItem(k);
  await storage.removeItem(STORAGE_KEY);
  if (listFailure) throw listFailure.error;
}

export interface ExportEnvelope {
  app: 'astro-guru';
  exportedAt: string;
  data: Record<string, unknown>;
}

/** Human-readable export so users own their data. Apps export through the store (`actions.exportData`), which includes `extras`. */
export function exportAppData(data: AppData, now: Date = new Date(), extras: Record<string, unknown> = {}): string {
  return exportDocument(appDocument(data, extras), now);
}

/** An export of a document exactly as given (a read-only store exports the stored document this way). */
export function exportDocument(document: Record<string, unknown>, now: Date = new Date()): string {
  const envelope: ExportEnvelope = { app: 'astro-guru', exportedAt: now.toISOString(), data: document };
  return JSON.stringify(envelope, null, 2);
}

/** Stable reason codes so apps can show a localized message. */
export type ImportErrorCode = 'not-json' | 'not-astro-guru' | 'invalid' | 'too-new';

export class ImportError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    message: string,
    readonly issues: string[] = [],
  ) {
    super(message);
    this.name = 'ImportError';
  }
}

/** The data of an export. Use `importAppDocument` to keep the fields this build does not know. */
export function importAppData(json: string): AppData {
  return importAppDocument(json).data;
}

/** The data of an export and its top-level fields this build does not know (pass both to `actions.replaceAll`). */
export function importAppDocument(json: string): { data: AppData; extras: Record<string, unknown> } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new ImportError('not-json', 'The file is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || (parsed as { app?: unknown }).app !== 'astro-guru') {
    throw new ImportError('not-astro-guru', 'This is not an Astro Guru export');
  }
  const result = parseAppDocument((parsed as { data?: unknown }).data);
  if (result.ok) return { data: result.data, extras: result.extras };
  if (result.reason === 'too-new') throw new ImportError('too-new', 'This export was made by a newer version of Astro Guru');
  throw new ImportError('invalid', 'The export contains invalid data', result.issues.map((i) => `${i.path}: ${i.message}`));
}
