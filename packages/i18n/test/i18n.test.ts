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
import { createI18n, en, formatCivilDate, formatClockTime, formatDuration, formatNotification, formatRangeOnDay, formatRangePartsOnDay, formatTime, joinRangeParts, formatTimeOnDay, hi, interpolate, lookup, civilDateInZone } from '../src';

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
    expect(t('notify.dailyShort', { tithi: 'एकादशी', nakshatra: 'रोहिणी' })).toBe('आज का पंचांग: एकादशी, रोहिणी');
    expect(interpolate('{{a}}-{{b}}', { a: 1 })).toBe('1-{{b}}');
  });

  it('formats times in the place’s zone, not the device’s', () => {
    const iso = '2026-01-15T07:14:58+05:30';
    expect(formatTime(iso, { locale: 'en', timeZone: 'Asia/Kolkata', hour12: false })).toBe('07:14');
    expect(formatTime(iso, { locale: 'en', timeZone: 'America/New_York', hour12: false })).toBe('20:44');
    expect(civilDateInZone(iso, 'America/New_York')).toBe('2026-01-14');
  });

  it('renders planned notifications with localized names and absolute times', () => {
    const opts = { locale: 'en' as const, timeZone: 'Asia/Kolkata', hour12: false };
    const text = formatNotification(
      { messageKey: 'notify.period.soon', params: { period: 'rahu-kaal', minutes: 10, start: '2026-01-15T13:49:29+05:30', end: '2026-01-15T15:08:24+05:30' } },
      opts,
    );
    // No "in 10 min": a reminder the OS delivers late must still be true.
    expect(text).toBe('Rahu Kaal begins at 13:49 and lasts until 15:08');
    const hiText = formatNotification(
      {
        messageKey: 'notify.tithi.tomorrow',
        params: { tithi: 'ekadashi', paksha: 'krishna', date: '2026-01-14', start: '2026-01-13T15:18:00+05:30', end: '2026-01-14T17:53:00+05:30' },
      },
      { ...opts, locale: 'hi' },
    );
    expect(hiText).toBe(`कल, ${formatCivilDate('2026-01-14', 'hi', 'medium')}, एकादशी है (कृष्ण पक्ष)। तिथि: 15:18 (पिछले दिन) – 17:53`);
  });

  it('shows times in the event’s zone and names the place when asked', () => {
    const text = formatNotification(
      {
        messageKey: 'notify.period.now',
        params: { period: 'rahu-kaal', minutes: 0, start: '2026-01-15T13:49:29+05:30', end: '2026-01-15T15:08:24+05:30', place: 'Bengaluru' },
        timeZone: 'Asia/Kolkata',
      },
      { locale: 'en', timeZone: 'America/New_York', hour12: false },
    );
    expect(text).toBe('Rahu Kaal is in effect from 13:49 until 15:08 (Bengaluru time)');
  });

  it('renders the daily digest, Sankranti, saved Muhurat and refresh notices', () => {
    const opts = { locale: 'en' as const, timeZone: 'Asia/Kolkata', hour12: false };
    expect(
      formatNotification(
        {
          messageKey: 'notify.daily',
          params: {
            date: '2026-01-15',
            tithi: 'dwadashi',
            nakshatra: 'jyeshtha',
            sunrise: '2026-01-15T07:14:58+05:30',
            sunset: '2026-01-15T17:47:00+05:30',
            rahuStart: '2026-01-15T13:49:29+05:30',
            rahuEnd: '2026-01-15T15:08:24+05:30',
          },
        },
        opts,
      ),
    ).toBe('Today’s Panchang: Dwadashi, Jyeshtha. Sunrise 07:14, sunset 17:47, Rahu Kaal 13:49–15:08');
    expect(
      formatNotification({ messageKey: 'notify.sankranti.today', params: { sign: 'makara', date: '2026-01-14', time: '2026-01-14T15:07:10+05:30' } }, opts),
    ).toBe('Sankranti today: the Sun enters sidereal Makara (Capricorn) at 15:07');
    expect(
      formatNotification(
        {
          messageKey: 'notify.muhurat',
          params: { title: 'Griha pravesh', date: '2026-02-05', start: '2026-02-05T23:30:00+05:30', end: '2026-02-06T00:40:00+05:30' },
        },
        opts,
      ),
    ).toBe(`Your saved Muhurat “Griha pravesh”: ${formatCivilDate('2026-02-05', 'en', 'medium')}, 23:30 – 00:40 (next day)`);
    expect(formatNotification({ messageKey: 'notify.refresh', params: { until: '2026-01-19T09:00:00+05:30' } }, opts)).toBe(
      `Reminders are planned until ${formatCivilDate('2026-01-19', 'en', 'medium')}, 09:00. Open Astro Guru to plan the next ones.`,
    );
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

describe('formatRangePartsOnDay', () => {
  // The output of formatRangeOnDay before it was rebuilt from these parts.
  function legacyRange(startIso: string, endIso: string, referenceDate: string, opts: { locale: 'en' | 'hi'; timeZone: string; hour12: boolean }) {
    const marker = (iso: string) => {
      const d = civilDateInZone(iso, opts.timeZone);
      return d > referenceDate ? lookup(opts.locale, 'common.nextDay') : d < referenceDate ? lookup(opts.locale, 'common.previousDay') : '';
    };
    const s = formatTime(startIso, opts);
    const e = formatTime(endIso, opts);
    const ms = marker(startIso);
    const me = marker(endIso);
    const range = (a: string, b: string) => interpolate(lookup(opts.locale, 'common.range'), { start: a, end: b });
    if (ms && ms === me) return `${range(s, e)} ${me}`;
    return range(ms ? `${s} ${ms}` : s, me ? `${e} ${me}` : e);
  }

  const cases: Array<[string, string, string]> = [
    ['2026-01-15T23:10:00+05:30', '2026-01-16T00:20:00+05:30', '2026-01-15'],
    ['2026-01-16T00:20:00+05:30', '2026-01-16T01:30:00+05:30', '2026-01-15'],
    ['2026-01-14T23:50:00+05:30', '2026-01-15T00:40:00+05:30', '2026-01-15'],
    ['2026-01-15T06:45:00+05:30', '2026-01-15T08:05:00+05:30', '2026-01-15'],
    ['2026-01-14T23:50:00+05:30', '2026-01-16T00:40:00+05:30', '2026-01-15'],
    // Nishita on 2026-01-15 at Varanasi
    ['2026-01-15T23:40:00+05:30', '2026-01-16T00:33:00+05:30', '2026-01-15'],
  ];

  it('joins to exactly the formatRangeOnDay text in every locale and clock', () => {
    for (const locale of ['en', 'hi'] as const) {
      for (const hour12 of [true, false]) {
        const opts = { locale, timeZone: 'Asia/Kolkata', hour12 };
        for (const [a, b, ref] of cases) {
          const parts = formatRangePartsOnDay(a, b, ref, opts);
          expect(joinRangeParts(parts, locale)).toBe(legacyRange(a, b, ref, opts));
          expect(formatRangeOnDay(a, b, ref, opts)).toBe(legacyRange(a, b, ref, opts));
        }
      }
    }
    expect(formatRangeOnDay('2026-01-15T23:40:00+05:30', '2026-01-16T00:33:00+05:30', '2026-01-15', { locale: 'en', timeZone: 'Asia/Kolkata', hour12: true })).toBe(
      '11:40 pm – 12:33 am (next day)',
    );
  });

  it('puts a shared marker after the range and otherwise marks each end', () => {
    const opts = { locale: 'en' as const, timeZone: 'Asia/Kolkata', hour12: false };
    expect(formatRangePartsOnDay('2026-01-16T00:20:00+05:30', '2026-01-16T01:30:00+05:30', '2026-01-15', opts)).toEqual({
      start: '00:20',
      end: '01:30',
      startMarker: '',
      endMarker: '',
      sharedMarker: '(next day)',
    });
    expect(formatRangePartsOnDay('2026-01-14T23:50:00+05:30', '2026-01-16T00:40:00+05:30', '2026-01-15', opts)).toEqual({
      start: '23:50',
      end: '00:40',
      startMarker: '(previous day)',
      endMarker: '(next day)',
      sharedMarker: '',
    });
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
