import { describe, expect, it } from 'vitest';
import {
  BACKUPS_KEY,
  CORRUPT_BACKUP_PREFIX,
  ImportError,
  KEY_PREFIX,
  listBackups,
  MemoryStorage,
  STORAGE_KEY,
  exportAppData,
  importAppData,
  loadAppData,
  saveAppData,
} from '../src/storage';
import { AppStoreReadOnlyError, createAppStore, selectActiveProfile } from '../src/store';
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
  tab(quiet = false): KeyValueStorage {
    const me = {};
    const announce = (key: string, value: string | null) => {
      for (const l of this.listeners) if (l.tab !== me && l.key === key) l.cb(value);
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
