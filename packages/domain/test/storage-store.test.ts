import { describe, expect, it } from 'vitest';
import {
  BACKUPS_KEY,
  CORRUPT_BACKUP_PREFIX,
  ImportError,
  KEY_PREFIX,
  deleteAllData,
  listBackups,
  MemoryStorage,
  STORAGE_KEY,
  exportAppData,
  importAppData,
  importAppDocument,
  loadAppData,
  parseAppDocument,
  saveAppData,
} from '../src/storage';
import { AppStoreReadOnlyError, createAppStore, mergeBirthDetails, selectActiveProfile } from '../src/store';
import { defaultAppData, type BirthDetails } from '../src/schemas';
import type { KeyValueStorage } from '../src/storage';

const place = { name: 'Pune', latitude: 18.5196, longitude: 73.8553, timeZone: 'Asia/Kolkata', countryCode: 'IN' };
const birth: BirthDetails = { date: '1992-08-15', time: '05:30', timeAccuracy: 'exact', place };
const fixedNow = () => new Date('2026-01-15T00:00:00.000Z');

describe('local storage document', () => {
  it('starts fresh, then round-trips through save/load', async () => {
    const s = new MemoryStorage();
    expect((await loadAppData(s)).status).toBe('fresh');
    const data = defaultAppData();
    data.preferences.language = 'hi';
    await saveAppData(s, data);
    const loaded = await loadAppData(s);
    expect(loaded.status).toBe('loaded');
    expect(loaded.data.preferences.language).toBe('hi');
  });

  it('backs up corrupt or invalid data instead of discarding it', async () => {
    const s = new MemoryStorage();
    s.setItem(STORAGE_KEY, '{not json');
    const r = await loadAppData(s, fixedNow);
    expect(r.status).toBe('recovered');
    expect(await listBackups(s)).toEqual([{ savedAt: '2026-01-15T00:00:00.000Z', document: '{not json' }]);

    s.setItem(STORAGE_KEY, JSON.stringify({ ...defaultAppData(), preferences: { language: 'xx' } }));
    expect((await loadAppData(s, () => new Date('2026-01-16T00:00:00Z'))).status).toBe('recovered');
  });

  it('exports and re-imports user data; rejects foreign or invalid files with reasons', () => {
    const data = defaultAppData();
    const json = exportAppData(data, fixedNow());
    expect(JSON.parse(json).exportedAt).toBe('2026-01-15T00:00:00.000Z');
    expect(importAppData(json)).toEqual(data);
    expect(() => importAppData('nope')).toThrow(ImportError);
    expect(() => importAppData('{"app":"other"}')).toThrow(expect.objectContaining({ code: 'not-astro-guru' }));
    expect(() => importAppData(JSON.stringify({ app: 'other', data }))).toThrow(/not an Astro Guru export/);
    try {
      importAppData(JSON.stringify({ app: 'astro-guru', data: { ...data, profiles: [{ id: '' }] } }));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ImportError);
      expect((e as ImportError).issues.length).toBeGreaterThan(0);
      expect((e as ImportError).code).toBe('invalid');
    }
  });
});

describe('app store', () => {
  it('refuses mutations before hydration (prevents silent data loss)', () => {
    const store = createAppStore(new MemoryStorage(), { saveDelayMs: 0 });
    expect(() => store.getState().actions.setPreferences({ language: 'hi' })).toThrow(/hydrate/);
  });

  it('adds profiles, sets the first one active and persists changes', async () => {
    const storage = new MemoryStorage();
    let n = 0;
    const store = createAppStore(storage, { saveDelayMs: 0, newId: () => `p${++n}`, now: fixedNow });
    expect(await store.getState().actions.hydrate()).toBe('fresh');
    const a = store.getState().actions.addProfile({ name: '  Asha ', relation: 'self', birth });
    store.getState().actions.addProfile({ name: 'Ravi', relation: 'family', birth: null });
    expect(a.name).toBe('Asha');
    expect(selectActiveProfile(store.getState())?.id).toBe('p1');
    await store.getState().actions.flush();

    const reloaded = createAppStore(storage, { saveDelayMs: 0 });
    await reloaded.getState().actions.hydrate();
    expect(reloaded.getState().profiles.map((p) => p.name)).toEqual(['Asha', 'Ravi']);

    store.getState().actions.removeProfile('p1');
    expect(store.getState().activeProfileId).toBe('p2');
  });

  it('validates preference and rule updates', async () => {
    const store = createAppStore(new MemoryStorage(), { saveDelayMs: 0 });
    await store.getState().actions.hydrate();
    expect(() => store.getState().actions.setPreferences({ place: { ...place, timeZone: 'Nowhere/City' } })).toThrow();
    store.getState().actions.setPreferences({ place, timeFormat: '24h' });
    expect(store.getState().preferences.timeFormat).toBe('24h');
    store.getState().actions.upsertRule({ id: 'r1', kind: 'period', period: 'rahu-kaal', minutesBefore: 15, enabled: true });
    store.getState().actions.upsertRule({ id: 'r1', kind: 'period', period: 'rahu-kaal', minutesBefore: 5, enabled: true });
    expect(store.getState().notificationRules.filter((r) => r.id === 'r1')).toHaveLength(1);
    expect(() =>
      store.getState().actions.upsertRule({ id: 'r2', kind: 'period', period: 'rahu-kaal', minutesBefore: 999, enabled: true }),
    ).toThrow();
  });

  it('accepts the newer rule fields and rejects bad ones', async () => {
    const store = createAppStore(new MemoryStorage(), { saveDelayMs: 0 });
    await store.getState().actions.hydrate();
    const { upsertRule } = store.getState().actions;
    upsertRule({ id: 'w', kind: 'period', period: 'rahu-kaal', minutesBefore: 15, enabled: true, weekdays: [1, 2, 3, 4, 5], place, ignoreQuietHours: false });
    upsertRule({ id: 's', kind: 'sankranti', signs: ['makara', 'mesha'], daysBefore: 1, at: '19:00', enabled: true });
    expect(store.getState().notificationRules.map((r) => r.id)).toContain('s');
    expect(() => upsertRule({ id: 'x', kind: 'period', period: 'rahu-kaal', minutesBefore: 5, enabled: true, weekdays: [] })).toThrow();
    expect(() => upsertRule({ id: 'x', kind: 'period', period: 'rahu-kaal', minutesBefore: 5, enabled: true, weekdays: [1, 1] })).toThrow();
    expect(() => upsertRule({ id: 'x', kind: 'period', period: 'rahu-kaal', minutesBefore: 5, enabled: true, weekdays: [7] })).toThrow();
    expect(() => upsertRule({ id: 'x', kind: 'sankranti', signs: ['makara', 'makara'], daysBefore: 0, at: '08:00', enabled: true })).toThrow();
  });

  it('saves, replaces and removes Muhurat windows, and persists them', async () => {
    const storage = new MemoryStorage();
    const store = createAppStore(storage, { saveDelayMs: 0 });
    await store.getState().actions.hydrate();
    const item = {
      id: 'm1',
      title: 'Griha pravesh',
      start: '2026-01-15T10:05:00+05:30',
      end: '2026-01-15T11:40:00+05:30',
      date: '2026-01-15',
      place,
      facts: { vara: 'thursday' as const, tithis: ['dwadashi' as const], nakshatras: ['jyeshtha' as const], preferred: ['abhijit-muhurta' as const], bestScore: 2 },
      remindMinutesBefore: 60,
      savedAt: '2026-01-10T09:00:00+05:30',
    };
    store.getState().actions.saveMuhurat(item);
    store.getState().actions.saveMuhurat({ ...item, remindMinutesBefore: null });
    expect(store.getState().savedMuhurats).toEqual([{ ...item, remindMinutesBefore: null }]);
    expect(() => store.getState().actions.saveMuhurat({ ...item, id: 'bad', end: item.start })).toThrow();
    expect(() => store.getState().actions.saveMuhurat({ ...item, id: 'bad', title: '   ' })).toThrow();
    await store.getState().actions.flush();
    const { data } = await loadAppData(storage);
    expect(data.savedMuhurats.map((m) => m.id)).toEqual(['m1']);
    store.getState().actions.removeMuhurat('m1');
    expect(store.getState().savedMuhurats).toEqual([]);
  });

  it('loads documents written before saved Muhurats existed', async () => {
    const storage = new MemoryStorage();
    const { savedMuhurats: _omit, ...old } = defaultAppData();
    storage.setItem(STORAGE_KEY, JSON.stringify(old));
    const { data, status } = await loadAppData(storage);
    expect(status).toBe('loaded');
    expect(data.savedMuhurats).toEqual([]);
  });

  it('resetAll deletes everything from the device', async () => {
    const storage = new MemoryStorage();
    const store = createAppStore(storage, { saveDelayMs: 0 });
    await store.getState().actions.hydrate();
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
    await store.getState().actions.resetAll();
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    expect(store.getState().profiles).toEqual([]);
  });
});

/**
 * One storage shared by several "tabs", like localStorage: a write by one
 * tab is announced to the others (the browser's `storage` event), never to
 * the writer. `quiet` tabs get no announcements, which stands for an event
 * that has not arrived yet.
 */
class SharedStorage {
  readonly map = new Map<string, string>();
  private listeners = new Set<{ tab: object; key: string; cb: (v: string | null) => void }>();
  /** While set, announcements wait in `held` (browsers dispatch the event in a later task). */
  private held: Array<() => void> | null = null;
  hold() {
    this.held = [];
  }
  release() {
    const held = this.held ?? [];
    this.held = null;
    for (const deliver of held) deliver();
  }
  tab(quiet = false): KeyValueStorage {
    const me = {};
    const announce = (key: string, value: string | null) => {
      for (const l of this.listeners) {
        if (l.tab === me || l.key !== key) continue;
        if (this.held) this.held.push(() => l.cb(value));
        else l.cb(value);
      }
    };
    return {
      getItem: (k) => this.map.get(k) ?? null,
      setItem: (k, v) => {
        this.map.set(k, v);
        announce(k, v);
      },
      removeItem: (k) => {
        this.map.delete(k);
        announce(k, null);
      },
      keys: () => [...this.map.keys()],
      subscribe: quiet
        ? undefined
        : (key, cb) => {
            const l = { tab: me, key, cb };
            this.listeners.add(l);
            return () => this.listeners.delete(l);
          },
    };
  }
  stored() {
    const raw = this.map.get(STORAGE_KEY);
    return raw === undefined ? null : JSON.parse(raw);
  }
}

async function openTab(shared: SharedStorage, quiet = false) {
  const store = createAppStore(shared.tab(quiet), { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [] });
  await store.getState().actions.hydrate();
  return store;
}

describe('several tabs on one storage (audit ARCH-01)', () => {
  it('keeps both tabs’ changes instead of the last whole copy', async () => {
    const shared = new SharedStorage();
    const a = await openTab(shared);
    const b = await openTab(shared);
    a.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await a.getState().actions.flush();
    expect(b.getState().profiles.map((p) => p.name)).toEqual(['Asha']); // event reached tab B
    b.getState().actions.setPreferences({ language: 'hi' });
    await b.getState().actions.flush();
    expect(shared.stored().profiles.map((p: { name: string }) => p.name)).toEqual(['Asha']);
    expect(shared.stored().preferences.language).toBe('hi');
    expect(a.getState().preferences.language).toBe('hi');
  });

  it('merges on save when the other tab’s change has not been announced yet', async () => {
    const shared = new SharedStorage();
    const a = await openTab(shared, true);
    const b = await openTab(shared, true);
    a.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await a.getState().actions.flush();
    expect(b.getState().profiles).toEqual([]); // B has not heard
    b.getState().actions.setPreferences({ language: 'hi' });
    await b.getState().actions.flush();
    expect(shared.stored().profiles.map((p: { name: string }) => p.name)).toEqual(['Asha']);
    expect(shared.stored().preferences.language).toBe('hi');
    expect(b.getState().profiles.map((p) => p.name)).toEqual(['Asha']); // B now shows the merged copy
  });

  it('drops a stale change that no longer applies', async () => {
    const shared = new SharedStorage();
    const a = await openTab(shared, true);
    const asha = a.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await a.getState().actions.flush();
    const b = await openTab(shared, true);
    a.getState().actions.removeProfile(asha.id);
    await a.getState().actions.flush();
    b.getState().actions.updateProfile(asha.id, { name: 'Asha R' }); // B still shows Asha
    b.getState().actions.setPreferences({ timeFormat: '24h' });
    await b.getState().actions.flush();
    expect(shared.stored().profiles).toEqual([]);
    expect(shared.stored().preferences.timeFormat).toBe('24h');
  });

  it('a deletion in one tab clears the others, and a stale tab cannot write the data back', async () => {
    const shared = new SharedStorage();
    const a = await openTab(shared);
    const b = await openTab(shared);
    const quiet = await openTab(shared, true);
    a.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await a.getState().actions.flush();
    await quiet.getState().actions.hydrate();
    expect(quiet.getState().profiles).toHaveLength(1);

    await a.getState().actions.resetAll();
    expect(b.getState().profiles).toEqual([]);
    b.getState().actions.addProfile({ name: 'Ravi', relation: 'family', birth: null });
    await b.getState().actions.flush();
    expect(shared.stored().profiles.map((p: { name: string }) => p.name)).toEqual(['Ravi']);

    // The quiet tab still shows Asha; its next change must not restore her.
    quiet.getState().actions.setPreferences({ theme: 'dark' });
    await quiet.getState().actions.flush();
    expect(shared.stored().profiles.map((p: { name: string }) => p.name)).toEqual(['Ravi']);
    expect(quiet.getState().profiles.map((p) => p.name)).toEqual(['Ravi']);
  });
});

/** Storage whose writes fail while `broken` is set. */
class FlakyStorage extends MemoryStorage {
  broken = false;
  failKeys: string[] | null = null; // null: every key
  override setItem(key: string, value: string): void {
    if (this.broken && (this.failKeys === null || this.failKeys.includes(key))) throw new Error('QuotaExceededError');
    super.setItem(key, value);
  }
}

describe('failed saves (audit ARCH-05)', () => {
  it('reports the failure, keeps the change and saves it once storage works again', async () => {
    const storage = new FlakyStorage();
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [] });
    await store.getState().actions.hydrate();
    storage.broken = true;
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    expect(await store.getState().actions.flush()).toBe(false);
    expect(store.getState().saveError).toBe('write-failed');
    expect(storage.getItem(STORAGE_KEY)).toBeNull();

    storage.broken = false;
    store.getState().actions.setPreferences({ language: 'hi' });
    expect(await store.getState().actions.flush()).toBe(true);
    expect(store.getState().saveError).toBeNull();
    expect(store.getState().lastSavedAt).toBe('2026-01-15T00:00:00.000Z');
    const saved = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(saved.profiles[0].name).toBe('Asha');
    expect(saved.preferences.language).toBe('hi');

    // And it keeps saving afterwards.
    store.getState().actions.setPreferences({ theme: 'dark' });
    await store.getState().actions.flush();
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).preferences.theme).toBe('dark');
  });

  it('retries on its own', async () => {
    const storage = new FlakyStorage();
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [5] });
    await store.getState().actions.hydrate();
    storage.broken = true;
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    expect(store.getState().saveError).toBe('write-failed');
    storage.broken = false;
    await new Promise((r) => setTimeout(r, 40));
    await store.getState().actions.flush();
    expect(store.getState().saveError).toBeNull();
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).profiles).toHaveLength(1);
  });

  it('delete-all still works after a failed save, and the failed change is not written later', async () => {
    const storage = new FlakyStorage();
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [] });
    await store.getState().actions.hydrate();
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    storage.broken = true;
    store.getState().actions.addProfile({ name: 'Ravi', relation: 'family', birth });
    await store.getState().actions.flush();
    storage.broken = false;
    await store.getState().actions.resetAll();
    expect(storage.keys()).toEqual([]);
    // The unsaved change was dropped with everything else: flush says so once, and writes nothing.
    expect(await store.getState().actions.flush()).toBe(false);
    expect(storage.keys()).toEqual([]);
    expect(await store.getState().actions.flush()).toBe(true);
    expect(storage.keys()).toEqual([]);
  });

  it('an unreadable document is never overwritten before its backup is stored', async () => {
    const storage = new FlakyStorage();
    storage.setItem(STORAGE_KEY, '{broken');
    storage.failKeys = [BACKUPS_KEY];
    storage.broken = true;
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [] });
    expect(await store.getState().actions.hydrate()).toBe('recovered');
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    expect(await store.getState().actions.flush()).toBe(false);
    expect(storage.getItem(STORAGE_KEY)).toBe('{broken');

    storage.broken = false;
    expect(await store.getState().actions.flush()).toBe(true);
    expect((await listBackups(storage)).map((b) => b.document)).toEqual(['{broken']);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).profiles[0].name).toBe('Asha');
  });
});

describe('backups and delete-all (audit TEST-2, SEC-08, ARCH-06)', () => {
  it('delete-all leaves no astro-guru key, including backups from older builds', async () => {
    const storage = new MemoryStorage();
    storage.setItem(`${CORRUPT_BACKUP_PREFIX}2026-01-01T00:00:00.000Z`, JSON.stringify({ profiles: [{ name: 'Asha', birth }] }));
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...defaultAppData(), schemaVersion: 'x', profiles: [{ name: 'Asha', birth }] }));
    storage.setItem('other-app:key', 'kept');
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow });
    expect(await store.getState().actions.hydrate()).toBe('recovered');
    expect(storage.getItem(BACKUPS_KEY)).toContain('1992-08-15');
    await store.getState().actions.resetAll();
    expect(storage.keys().filter((k) => k.startsWith(KEY_PREFIX))).toEqual([]);
    expect(storage.getItem('other-app:key')).toBe('kept');
  });

  it('keeps one backup per distinct document and at most three', async () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{a');
    await loadAppData(storage, fixedNow);
    await loadAppData(storage, fixedNow); // same unreadable text again: no second copy
    expect(await listBackups(storage)).toHaveLength(1);
    for (const t of ['{b', '{c', '{d']) {
      storage.setItem(STORAGE_KEY, t);
      await loadAppData(storage, fixedNow);
    }
    expect((await listBackups(storage)).map((b) => b.document)).toEqual(['{b', '{c', '{d']);
  });
});

describe('documents from other app versions (audit ARCH-02)', () => {
  it('keeps fields a newer version added, through load, edit and save', async () => {
    const storage = new MemoryStorage();
    const doc = defaultAppData();
    const newer = {
      ...doc,
      schemaVersion: 2,
      futureTopLevel: { a: 1 },
      preferences: { ...doc.preferences, futurePref: 'x' },
      profiles: [{ id: 'p1', name: 'Asha', relation: 'self', birth: { ...birth, place: { ...place, futurePlace: 3 } }, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', tags: ['a'] }],
      activeProfileId: 'p1',
      notificationRules: [{ ...doc.notificationRules[0], futureRule: true }],
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(newer));
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow });
    expect(await store.getState().actions.hydrate()).toBe('loaded');
    store.getState().actions.updateProfile('p1', { name: 'Asha R' });
    store.getState().actions.setPreferences({ language: 'hi' });
    await store.getState().actions.flush();
    const saved = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(saved.schemaVersion).toBe(2);
    expect(saved.futureTopLevel).toEqual({ a: 1 });
    expect(saved.preferences).toMatchObject({ futurePref: 'x', language: 'hi' });
    expect(saved.profiles[0]).toMatchObject({ name: 'Asha R', tags: ['a'] });
    expect(saved.profiles[0].birth.place.futurePlace).toBe(3);
    expect(saved.notificationRules[0].futureRule).toBe(true);
    expect('futureTopLevel' in store.getState()).toBe(false); // unknown top-level fields stay out of the state
  });

  it('never opens or overwrites a document that needs a newer app', async () => {
    const storage = new MemoryStorage();
    const text = JSON.stringify({ ...defaultAppData(), schemaVersion: 3, minReaderVersion: 2, profiles: 'new shape' });
    storage.setItem(STORAGE_KEY, text);
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow });
    expect(await store.getState().actions.hydrate()).toBe('too-new');
    expect(store.getState().readOnly).toBe(true);
    expect(() => store.getState().actions.setPreferences({ language: 'hi' })).toThrow(AppStoreReadOnlyError);
    await store.getState().actions.flush();
    expect(storage.getItem(STORAGE_KEY)).toBe(text);
    expect(await listBackups(storage)).toEqual([]);
    // The person can still delete everything.
    await store.getState().actions.resetAll();
    expect(storage.keys()).toEqual([]);
    expect(store.getState().readOnly).toBe(false);
  });

  it('refuses to import an export that needs a newer app', () => {
    const data = { ...defaultAppData(), schemaVersion: 2, minReaderVersion: 2 };
    expect(() => importAppData(JSON.stringify({ app: 'astro-guru', data }))).toThrow(expect.objectContaining({ code: 'too-new' }));
  });

  it('refuses a document whose minReaderVersion exceeds its own version', () => {
    const data = { ...defaultAppData(), schemaVersion: 1, minReaderVersion: 2 };
    expect(() => importAppData(JSON.stringify({ app: 'astro-guru', data }))).toThrow(ImportError);
  });
});

/** Storage whose calls take effect at once and settle later, like an async adapter. */
class SlowStorage extends MemoryStorage {
  readonly listeners: Array<(v: string | null) => void> = [];
  private later<T>(v: T): Promise<T> {
    return new Promise((r) => setTimeout(() => r(v), 20));
  }
  override getItem(k: string): string | null {
    return super.getItem(k);
  }
  async get(k: string) {
    return this.later(super.getItem(k));
  }
  asKeyValue(): KeyValueStorage {
    return {
      getItem: (k) => this.later(super.getItem(k)),
      setItem: (k, v) => {
        super.setItem(k, v);
        return this.later(undefined);
      },
      removeItem: (k) => {
        super.removeItem(k);
        return this.later(undefined);
      },
      keys: () => this.later(super.keys()),
      subscribe: (_k, cb) => {
        this.listeners.push(cb);
        return () => {};
      },
    };
  }
}

const names = (profiles: ReadonlyArray<{ name: string }> | undefined) => (profiles ?? []).map((p) => p.name);

describe('data-layer review of commit 7e476d5', () => {
  it('a late storage event does not roll back what this tab already merged and saved', async () => {
    const shared = new SharedStorage();
    const a = await openTab(shared);
    const b = await openTab(shared);
    shared.hold();
    a.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await a.getState().actions.flush();
    const ravi = b.getState().actions.addProfile({ name: 'Ravi', relation: 'family', birth: null });
    await b.getState().actions.flush(); // B reads A's write, merges and stores both
    expect(names(shared.stored().profiles)).toEqual(['Asha', 'Ravi']);
    shared.release(); // A's old event reaches B only now
    await b.getState().actions.flush();
    await a.getState().actions.flush();
    expect(names(b.getState().profiles)).toEqual(['Asha', 'Ravi']);
    expect(names(a.getState().profiles)).toEqual(['Asha', 'Ravi']);
    expect(() => b.getState().actions.updateProfile(ravi.id, { name: 'Ravi K' })).not.toThrow();
  });

  it('a late deletion event does not drop changes made after this tab wrote onto the deleted storage', async () => {
    const shared = new SharedStorage();
    const a = await openTab(shared);
    a.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await a.getState().actions.flush();
    const b = await openTab(shared);
    shared.hold();
    await a.getState().actions.resetAll();
    b.getState().actions.addProfile({ name: 'Meera', relation: 'self', birth: null });
    await b.getState().actions.flush(); // B sees the deletion and stores only Meera
    b.getState().actions.addProfile({ name: 'Kiran', relation: 'family', birth: null });
    shared.release();
    expect(await b.getState().actions.flush()).toBe(true);
    expect(names(shared.stored().profiles)).toEqual(['Meera', 'Kiran']);
    expect(names(b.getState().profiles)).toEqual(['Meera', 'Kiran']);
  });

  it('a newer document that this build cannot validate is read-only, never overwritten', async () => {
    const v2 = { ...defaultAppData(), schemaVersion: 2, profiles: [{ id: 'n', name: 'N'.repeat(90), relation: 'self', birth: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }], activeProfileId: 'n' };
    expect(parseAppDocument(v2)).toMatchObject({ ok: false, reason: 'too-new', schemaVersion: 2 });
    // The same problem in this build's own version is damage, not a newer format.
    expect(parseAppDocument({ ...v2, schemaVersion: 1 })).toMatchObject({ ok: false, reason: 'invalid' });

    const shared = new SharedStorage();
    const tab = await openTab(shared);
    tab.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await tab.getState().actions.flush();
    const text = JSON.stringify(v2);
    shared.tab(true).setItem(STORAGE_KEY, text); // a newer build in another tab; this tab hears of it
    await tab.getState().actions.flush();
    expect(tab.getState().readOnly).toBe(true);
    expect(() => tab.getState().actions.setPreferences({ theme: 'dark' })).toThrow(AppStoreReadOnlyError);
    expect(shared.map.get(STORAGE_KEY)).toBe(text);
    expect(await listBackups(shared.tab(true))).toEqual([]);

    // A quiet tab with an unsaved change finds out on save, and drops its change instead of writing.
    const storage = new MemoryStorage();
    const quiet = createAppStore(storage, { saveDelayMs: 10_000, now: fixedNow, retryDelaysMs: [] });
    await quiet.getState().actions.hydrate();
    quiet.getState().actions.addProfile({ name: 'Ravi', relation: 'self', birth: null });
    storage.setItem(STORAGE_KEY, text);
    expect(await quiet.getState().actions.flush()).toBe(false); // the change could not be stored
    expect(quiet.getState().readOnly).toBe(true);
    expect(storage.getItem(STORAGE_KEY)).toBe(text);
    expect(await quiet.getState().actions.flush()).toBe(true); // reported once
    expect((await loadAppData(storage)).status).toBe('too-new');
  });

  it('export keeps a newer version’s top-level fields, and import replaces them with the file’s', async () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...defaultAppData(), schemaVersion: 2, journal: [{ note: 'private note' }] }));
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [] });
    expect(await store.getState().actions.hydrate()).toBe('loaded');
    const exported = JSON.parse(store.getState().actions.exportData(fixedNow()));
    expect(exported).toMatchObject({ app: 'astro-guru', exportedAt: '2026-01-15T00:00:00.000Z', data: { schemaVersion: 2, journal: [{ note: 'private note' }] } });

    const file = (data: Record<string, unknown>) => JSON.stringify({ app: 'astro-guru', exportedAt: 'x', data });
    const v2 = importAppDocument(file({ ...defaultAppData(), schemaVersion: 2, journal: [{ note: 'from export' }] }));
    expect(v2.extras).toEqual({ journal: [{ note: 'from export' }] });
    store.getState().actions.replaceAll(v2.data, v2.extras);
    await store.getState().actions.flush();
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toMatchObject({ schemaVersion: 2, journal: [{ note: 'from export' }] });

    const v1 = importAppDocument(file(defaultAppData()));
    store.getState().actions.replaceAll(v1.data, v1.extras);
    await store.getState().actions.flush();
    const stored = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(stored.schemaVersion).toBe(1);
    expect('journal' in stored).toBe(false); // no v2 fields left beside a v1 body
    expect(JSON.parse(store.getState().actions.exportData()).data).toEqual(stored);
  });

  it('an import keeps its fields when it is merged onto another tab’s newer write', async () => {
    const shared = new SharedStorage();
    const a = await openTab(shared, true);
    const b = await openTab(shared, true);
    const imported = importAppDocument(JSON.stringify({ app: 'astro-guru', data: { ...defaultAppData(), schemaVersion: 2, journal: ['j'] } }));
    shared.map.set(STORAGE_KEY, JSON.stringify({ ...defaultAppData(), schemaVersion: 2, other: 'x' }));
    a.getState().actions.replaceAll(imported.data, imported.extras);
    await a.getState().actions.flush(); // A merges its import onto the other write
    expect(shared.stored()).toMatchObject({ journal: ['j'] });
    expect('other' in shared.stored()).toBe(false);
    b.getState().actions.setPreferences({ timeFormat: '24h' }); // B has not heard of either write
    await b.getState().actions.flush();
    expect(shared.stored()).toMatchObject({ journal: ['j'], preferences: { timeFormat: '24h' } });
  });

  it('a read-only store exports the stored document unchanged, not empty defaults', async () => {
    const storage = new MemoryStorage();
    const doc = { ...defaultAppData(), schemaVersion: 3, minReaderVersion: 2, profiles: 'new shape', extra: { a: 1 } };
    storage.setItem(STORAGE_KEY, JSON.stringify(doc));
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow });
    expect(await store.getState().actions.hydrate()).toBe('too-new');
    expect(JSON.parse(store.getState().actions.exportData(fixedNow())).data).toEqual(doc);
  });

  it('editing a profile keeps birth fields the form does not show, and seconds it showed as HH:MM', async () => {
    const storage = new MemoryStorage();
    const stored = { ...birth, time: '06:45:30', rectifiedFrom: { time: '06:40' } };
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...defaultAppData(), profiles: [{ id: 'p1', name: 'Asha', relation: 'self', birth: stored, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }], activeProfileId: 'p1' }),
    );
    const store = createAppStore(storage, { saveDelayMs: 0, now: fixedNow });
    await store.getState().actions.hydrate();
    // What both apps' forms submit: date, HH:MM, accuracy and place only.
    const fromForm = { date: stored.date, time: '06:45', timeAccuracy: stored.timeAccuracy, place: stored.place };
    store.getState().actions.updateProfile('p1', { name: 'Asha R', birth: fromForm });
    await store.getState().actions.flush();
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).profiles[0]).toMatchObject({ name: 'Asha R', birth: { time: '06:45:30', rectifiedFrom: { time: '06:40' } } });
    store.getState().actions.updateProfile('p1', { birth: { ...fromForm, time: '07:10' } });
    expect(store.getState().profiles[0]!.birth).toMatchObject({ time: '07:10', rectifiedFrom: { time: '06:40' } });
    store.getState().actions.updateProfile('p1', { birth: { ...fromForm, time: null, timeAccuracy: 'unknown' } });
    expect(store.getState().profiles[0]!.birth).toMatchObject({ time: null, timeAccuracy: 'unknown' });
    expect(mergeBirthDetails(null, fromForm)).toEqual(fromForm);
    expect(mergeBirthDetails(stored, null)).toBeNull();
  });

  it('a failed delete-all keeps the unsaved changes when the document is still stored', async () => {
    const storage = new FlakyStorage();
    const store = createAppStore(storage, { saveDelayMs: 10_000, now: fixedNow, retryDelaysMs: [] });
    await store.getState().actions.hydrate();
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    store.getState().actions.addProfile({ name: 'Ravi', relation: 'family', birth: null }); // waiting for the debounce
    const removeItem = storage.removeItem.bind(storage);
    storage.removeItem = () => {
      throw new Error('SQLITE_BUSY');
    };
    await expect(store.getState().actions.resetAll()).rejects.toThrow('SQLITE_BUSY');
    storage.removeItem = removeItem;
    expect(names(store.getState().profiles)).toEqual(['Asha', 'Ravi']);
    expect(await store.getState().actions.flush()).toBe(true);
    expect(names(JSON.parse(storage.getItem(STORAGE_KEY)!).profiles)).toEqual(['Asha', 'Ravi']);
  });

  it('delete-all still removes the document and backups when keys cannot be listed, then reports the failure', async () => {
    const storage = new MemoryStorage();
    const store = createAppStore(storage, { saveDelayMs: 10_000, now: fixedNow, retryDelaysMs: [] });
    await store.getState().actions.hydrate();
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    storage.setItem(BACKUPS_KEY, '[]');
    storage.setItem(`${CORRUPT_BACKUP_PREFIX}old`, 'x');
    store.getState().actions.setPreferences({ language: 'hi' }); // waiting for the debounce
    storage.keys = () => {
      throw new Error('SecurityError');
    };
    await expect(store.getState().actions.resetAll()).rejects.toThrow('SecurityError');
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    expect(storage.getItem(BACKUPS_KEY)).toBeNull();
    expect(storage.getItem(`${CORRUPT_BACKUP_PREFIX}old`)).toBe('x'); // unlisted: reported, not hidden
    expect(store.getState().profiles).toEqual([]);
    expect(store.getState().preferences.language).toBe('en');
    expect(await store.getState().actions.flush()).toBe(false); // the unsaved change went with the rest
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    await expect(deleteAllData(storage)).rejects.toThrow('SecurityError');
  });

  it('with async storage, a change made during delete-all does not write the data back', async () => {
    const slow = new SlowStorage();
    const store = createAppStore(slow.asKeyValue(), { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [] });
    await store.getState().actions.hydrate();
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    const reset = store.getState().actions.resetAll();
    store.getState().actions.setPreferences({ theme: 'dark' });
    await reset;
    expect(await store.getState().actions.flush()).toBe(false);
    expect(slow.keys()).toEqual([]);
    expect(store.getState().profiles).toEqual([]);
    expect(store.getState().preferences.theme).not.toBe('dark');
  });

  it('with async storage, a deletion elsewhere during a write clears this tab once the write settles', async () => {
    const slow = new SlowStorage();
    const store = createAppStore(slow.asKeyValue(), { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [] });
    await store.getState().actions.hydrate();
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    store.getState().actions.addProfile({ name: 'Ravi', relation: 'family', birth: null });
    const flushed = store.getState().actions.flush();
    await new Promise((r) => setTimeout(r, 30)); // the read has settled; the write is in flight
    slow.removeItem(STORAGE_KEY); // another tab deletes everything
    for (const l of slow.listeners) l(null);
    await flushed; // flush also waits for the check the event queued meanwhile
    expect(slow.getItem(STORAGE_KEY)).toBeNull();
    expect(store.getState().profiles).toEqual([]);
  });

  it('with async storage, a debounced save that comes due during delete-all does not write the data back', async () => {
    // Every call takes effect at once and settles 20 ms later. The deletion lists keys (0-20 ms),
    // removes the backups (20-40) and one old key (40-60), then the document (60). A save due at
    // 50 ms would read the document before it is removed and write it back at 70 ms.
    const slow = new SlowStorage();
    const store = createAppStore(slow.asKeyValue(), { saveDelayMs: 50, now: fixedNow, retryDelaysMs: [] });
    await store.getState().actions.hydrate();
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    slow.setItem(BACKUPS_KEY, '[]');
    slow.setItem(`${CORRUPT_BACKUP_PREFIX}old`, 'x');
    const reset = store.getState().actions.resetAll();
    store.getState().actions.setPreferences({ theme: 'dark' }); // due at 50 ms, during the deletion
    await reset;
    await new Promise((r) => setTimeout(r, 120));
    expect(slow.keys()).toEqual([]);
    expect(store.getState().profiles).toEqual([]);
    expect(await store.getState().actions.flush()).toBe(false);
    expect(slow.keys()).toEqual([]);
  });

  it('with async storage, delete-all waits for a save in flight and nothing is written back', async () => {
    const slow = new SlowStorage();
    const store = createAppStore(slow.asKeyValue(), { saveDelayMs: 0, now: fixedNow, retryDelaysMs: [] });
    await store.getState().actions.hydrate();
    store.getState().actions.addProfile({ name: 'Asha', relation: 'self', birth });
    await store.getState().actions.flush();
    store.getState().actions.addProfile({ name: 'Ravi', relation: 'family', birth: null }); // its save starts now
    await new Promise((r) => setTimeout(r, 5)); // the save is reading
    const states: string[][] = [];
    const stop = store.subscribe((s) => states.push(names(s.profiles)));
    await store.getState().actions.resetAll();
    stop();
    expect(slow.keys()).toEqual([]);
    expect(store.getState().profiles).toEqual([]);
    expect(states.at(-1)).toEqual([]);
    await new Promise((r) => setTimeout(r, 60));
    expect(slow.keys()).toEqual([]);
  });
});
