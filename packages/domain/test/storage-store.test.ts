import { describe, expect, it } from 'vitest';
import {
  CORRUPT_BACKUP_PREFIX,
  ImportError,
  MemoryStorage,
  STORAGE_KEY,
  exportAppData,
  importAppData,
  loadAppData,
  saveAppData,
} from '../src/storage';
import { createAppStore, selectActiveProfile } from '../src/store';
import { defaultAppData, type BirthDetails } from '../src/schemas';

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
    expect(s.getItem(`${CORRUPT_BACKUP_PREFIX}2026-01-15T00:00:00.000Z`)).toBe('{not json');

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
