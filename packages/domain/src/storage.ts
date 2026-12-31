import { AppDataSchema, defaultAppData, type AppData } from './schemas';

/**
 * Local-first persistence. All user data (profiles, birth details,
 * preferences, notification rules) lives in one versioned JSON document in a
 * key-value store supplied by the platform:
 *   - web: window.localStorage (see `browserLocalStorage`)
 *   - mobile: expo-sqlite's kv-store (adapter lives in apps/mobile)
 *   - tests: `MemoryStorage`
 * Nothing leaves the device unless the user signs in and enables sync.
 */

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem(key: string): Promise<void> | void;
}

export const STORAGE_KEY = 'astro-guru:data';
export const CORRUPT_BACKUP_PREFIX = 'astro-guru:corrupt:';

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
}

/** window.localStorage when available (browser), otherwise null. */
export function browserLocalStorage(): KeyValueStorage | null {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (!ls) return null;
    const probe = '__astro_guru_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return null; // private mode / disabled storage
  }
}

/**
 * Migrations from older document versions. Each entry upgrades version n to
 * n + 1. Version 1 is the first release, so the list is empty; add entries
 * here (never edit old ones) when AppDataSchema changes shape.
 */
type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;
const MIGRATIONS: Record<number, Migration> = {};

function migrate(doc: Record<string, unknown>): { doc: Record<string, unknown>; migrated: boolean } {
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 0;
  let migrated = false;
  while (MIGRATIONS[version]) {
    doc = MIGRATIONS[version]!(doc);
    version += 1;
    doc.schemaVersion = version;
    migrated = true;
  }
  return { doc, migrated };
}

export type LoadStatus = 'fresh' | 'loaded' | 'migrated' | 'recovered';

/**
 * Load and validate the stored document. Invalid or unreadable data is never
 * silently discarded: it is copied to a timestamped backup key first and the
 * app starts from defaults (status "recovered").
 */
export async function loadAppData(storage: KeyValueStorage, now: () => Date = () => new Date()): Promise<{ data: AppData; status: LoadStatus }> {
  const raw = await storage.getItem(STORAGE_KEY);
  if (raw === null) return { data: defaultAppData(), status: 'fresh' };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) throw new Error('not an object');
    const { doc, migrated } = migrate(parsed as Record<string, unknown>);
    const result = AppDataSchema.safeParse(doc);
    if (!result.success) throw new Error(result.error.message);
    if (migrated) await saveAppData(storage, result.data);
    return { data: result.data, status: migrated ? 'migrated' : 'loaded' };
  } catch {
    await storage.setItem(`${CORRUPT_BACKUP_PREFIX}${now().toISOString()}`, raw);
    return { data: defaultAppData(), status: 'recovered' };
  }
}

export async function saveAppData(storage: KeyValueStorage, data: AppData): Promise<void> {
  const valid = AppDataSchema.parse(data);
  await storage.setItem(STORAGE_KEY, JSON.stringify(valid));
}

/** Remove all of the user's data from this device. */
export async function deleteAllData(storage: KeyValueStorage, extraKeys: string[] = []): Promise<void> {
  await storage.removeItem(STORAGE_KEY);
  for (const k of extraKeys) await storage.removeItem(k);
}

export interface ExportEnvelope {
  app: 'astro-guru';
  exportedAt: string;
  data: AppData;
}

/** Human-readable export so users own their data. */
export function exportAppData(data: AppData, now: Date = new Date()): string {
  const envelope: ExportEnvelope = { app: 'astro-guru', exportedAt: now.toISOString(), data };
  return JSON.stringify(envelope, null, 2);
}

/** Stable reason codes so apps can show a localized message. */
export type ImportErrorCode = 'not-json' | 'not-astro-guru' | 'invalid';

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

export function importAppData(json: string): AppData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new ImportError('not-json', 'The file is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || (parsed as { app?: unknown }).app !== 'astro-guru') {
    throw new ImportError('not-astro-guru', 'This is not an Astro Guru export');
  }
  const { doc } = migrate({ ...((parsed as { data?: Record<string, unknown> }).data ?? {}) });
  const result = AppDataSchema.safeParse(doc);
  if (!result.success) {
    throw new ImportError(
      'invalid',
      'The export contains invalid data',
      result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    );
  }
  return result.data;
}
