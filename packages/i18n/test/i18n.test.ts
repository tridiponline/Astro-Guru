import { describe, expect, it } from 'vitest';
import {
  CHOGHADIYA_KEYS,
  GRAHAS,
  KARANA_KEYS,
  LUNAR_MONTH_KEYS,
  MUHURAT_RULES,
  KUNDLI_WARNINGS,
  NAKSHATRA_KEYS,
  PERIOD_KEYS,
  RASHI_KEYS,
  RITU_KEYS,
  TITHI_KEYS,
  VARA_KEYS,
  YOGA_KEYS,
} from '@astro-guru/astrology-engine';
import { createI18n, en, formatClockTime, formatDuration, formatNotification, formatRangeOnDay, formatTime, formatTimeOnDay, hi, interpolate, lookup, civilDateInZone } from '../src';

function leaves(obj: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [kk, vv] of leaves(v, key)) out.set(kk, vv);
  }
  return out;
}

const placeholders = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

describe('locale catalogs', () => {
  const enLeaves = leaves(en);
  const hiLeaves = leaves(hi);

  it('Hindi has exactly the English keys, all non-empty, with the same placeholders', () => {
    expect([...hiLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());
    for (const [k, v] of hiLeaves) {
      expect(v.trim().length, k).toBeGreaterThan(0);
      expect(placeholders(v), k).toEqual(placeholders(enLeaves.get(k)!));
    }
  });

  it('every engine key has a label in every locale', () => {
    const groups: Array<[string, readonly string[]]> = [
      ['tithi', TITHI_KEYS],
      ['nakshatra', NAKSHATRA_KEYS],
      ['yoga', YOGA_KEYS],
      ['karana', KARANA_KEYS],
      ['rashi', RASHI_KEYS],
      ['vara', VARA_KEYS],
      ['month', LUNAR_MONTH_KEYS],
      ['ritu', RITU_KEYS],
      ['graha', GRAHAS],
      ['period', PERIOD_KEYS],
      ['choghadiya', CHOGHADIYA_KEYS],
      ['muhurat.rule', MUHURAT_RULES],
      ['grahaShort', GRAHAS],
      ['kundli.warning', KUNDLI_WARNINGS],
      ['paksha', ['shukla', 'krishna']],
      ['quality', ['auspicious', 'neutral', 'inauspicious']],
      ['ayana', ['uttarayana', 'dakshinayana']],
    ];
    const missing: string[] = [];
    for (const [ns, keys] of groups) {
      for (const k of keys) {
        if (!enLeaves.has(`${ns}.${k}`)) missing.push(`en ${ns}.${k}`);
        if (!hiLeaves.has(`${ns}.${k}`)) missing.push(`hi ${ns}.${k}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('the approximate-birth-time note covers the navamsa (D9) ascendant as well as the houses (CALC-12)', () => {
    // The engine raises 'navamsa-ascendant-sensitive' only for a computed D9 change
    // within ±5 minutes; an approximate time is disclosed by this note alone.
    expect(en.kundli.warning['birth-time-approximate']).toMatch(/ascendant changes sign about every two hours/);
    expect(en.kundli.warning['birth-time-approximate']).toMatch(/navamsa \(D9\) ascendant about every 13 minutes/);
    expect(en.kundli.warning['birth-time-approximate']).toMatch(/the houses and the navamsa chart may differ/);
    expect(hi.kundli.warning['birth-time-approximate']).toMatch(/नवांश \(D9\) लग्न लगभग हर 13 मिनट/);
    expect(hi.kundli.warning['birth-time-approximate']).toMatch(/भाव और नवांश चक्र अलग हो सकते हैं/);
  });

  it('Hindi labels for engine keys are in Devanagari', () => {
    for (const [k, v] of hiLeaves) {
      if (/^(tithi|nakshatra|yoga|karana|rashi|vara|month|ritu|period|choghadiya)\./.test(k)) {
        expect(v, k).toMatch(/[\u0900-\u097F]/);
      }
    }
  });
});

describe('lookup and formatting', () => {
  it('looks up dotted keys with English fallback', () => {
    expect(lookup('hi', 'tithi.ekadashi')).toBe('एकादशी');
    expect(lookup('en', 'yoga.shukla')).toBe('Shukla');
    expect(lookup('en', 'paksha.shukla')).toBe('Shukla Paksha');
    expect(lookup('hi', 'does.not.exist')).toBe('does.not.exist');
  });

  it('i18next instance renders interpolations', () => {
    const t = createI18n('hi').t;
    expect(t('notify.tithi.today', { tithi: 'एकादशी', paksha: 'कृष्ण पक्ष' })).toBe('आज एकादशी है (कृष्ण पक्ष)');
    expect(interpolate('{{a}}-{{b}}', { a: 1 })).toBe('1-{{b}}');
  });

  it('formats times in the place’s zone, not the device’s', () => {
    const iso = '2026-01-15T07:14:58+05:30';
    expect(formatTime(iso, { locale: 'en', timeZone: 'Asia/Kolkata', hour12: false })).toBe('07:14');
    expect(formatTime(iso, { locale: 'en', timeZone: 'America/New_York', hour12: false })).toBe('20:44');
    expect(civilDateInZone(iso, 'America/New_York')).toBe('2026-01-14');
  });

  it('renders planned notifications with localized names and times', () => {
    const text = formatNotification(
      { messageKey: 'notify.period.soon', params: { period: 'rahu-kaal', minutes: 10, start: '2026-01-15T13:49:29+05:30', end: '2026-01-15T15:08:24+05:30' } },
      { locale: 'en', timeZone: 'Asia/Kolkata', hour12: false },
    );
    expect(text).toBe('Rahu Kaal starts in 10 min (13:49–15:08)');
    const hiText = formatNotification(
      { messageKey: 'notify.tithi.tomorrow', params: { tithi: 'ekadashi', paksha: 'krishna' } },
      { locale: 'hi', timeZone: 'Asia/Kolkata', hour12: false },
    );
    expect(hiText).toBe('कल एकादशी है (कृष्ण पक्ष)');
  });

  it('marks times and ranges that cross midnight once', () => {
    const opts = { locale: 'en' as const, timeZone: 'Asia/Kolkata', hour12: false };
    expect(formatTimeOnDay('2026-01-15T23:10:00+05:30', '2026-01-15', opts)).toBe('23:10');
    expect(formatTimeOnDay('2026-01-16T00:20:00+05:30', '2026-01-15', opts)).toBe('00:20 (next day)');
    expect(formatRangeOnDay('2026-01-15T23:10:00+05:30', '2026-01-16T00:20:00+05:30', '2026-01-15', opts)).toBe('23:10 – 00:20 (next day)');
    expect(formatRangeOnDay('2026-01-16T00:20:00+05:30', '2026-01-16T01:30:00+05:30', '2026-01-15', opts)).toBe('00:20 – 01:30 (next day)');
    expect(formatRangeOnDay('2026-01-14T23:50:00+05:30', '2026-01-15T00:40:00+05:30', '2026-01-15', opts)).toBe('23:50 (previous day) – 00:40');
    expect(formatRangeOnDay('2026-01-16T00:20:00+05:30', '2026-01-16T01:30:00+05:30', '2026-01-15', { ...opts, locale: 'hi' })).toBe('00:20 – 01:30 (अगले दिन)');
  });
});

describe('formatClockTime', () => {
  it('formats a wall-clock time without shifting it by any zone', () => {
    expect(formatClockTime('06:30', 'en', true)).toBe('6:30 am');
    expect(formatClockTime('18:05:30', 'en', false)).toBe('18:05');
    expect(formatClockTime('00:15', 'en', true)).toBe('12:15 am');
  });
});

describe('formatDuration', () => {
  it('uses hours only when there is at least one', () => {
    expect(formatDuration(45, 'en')).toBe('45 min');
    expect(formatDuration(79, 'en')).toBe('1 h 19 min');
    expect(formatDuration(120, 'hi')).toBe('2 घंटे');
    expect(formatDuration(121, 'hi')).toBe('2 घंटे 1 मिनट');
  });
});
