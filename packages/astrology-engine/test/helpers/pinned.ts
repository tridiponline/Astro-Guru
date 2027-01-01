/**
 * Expected values for the traditional time-division tables, on a synthetic
 * 12-hour day (sunrise 06:00, sunset 18:00, next sunrise 06:00), and other
 * pinned engine values (lunar months, the planner's Brahma Muhurta, samvat at
 * sunrise, Kundli warnings). Shared by the engine tests and the calculation
 * verification register.
 *
 * These are "pinned" values: the familiar weekday clock times that almanacs
 * print for a 12-hour day, or engine output fixed by a test. No citable
 * edition is stored in the repository (see the source notes in
 * src/panchang/tables.ts and docs/CALCULATION_VERIFICATION.md).
 */
import { computeKundli, type KundliInput } from '../../src/kundli/kundli';
import { findMuhurat, type MuhuratCriteria, type MuhuratResult } from '../../src/muhurat/planner';
import { hinduDayBounds } from '../../src/panchang/dayBoundaries';
import { computePanchang, type Panchang } from '../../src/panchang/panchang';
import { brahmaMuhurta, type DayBoundaries, type Interval } from '../../src/panchang/periods';
import { RASHI_KEYS, type RashiKey } from '../../src/panchang/tables';
import type { GeoLocation } from '../../src/riseSet';
import { addDays, toLocalIso } from '../../src/time';

export const HOUR_MS = 3_600_000;

/** Synthetic day: sunrise at t = 0 (06:00), sunset at 12 h, next sunrise at 24 h. */
export function syntheticDay(weekday: number): DayBoundaries {
  return { previousSunset: -12 * HOUR_MS, sunrise: 0, sunset: 12 * HOUR_MS, nextSunrise: 24 * HOUR_MS, weekday };
}

/**
 * "HH:MM–HH:MM" clock times on the synthetic day (t = 0 is 06:00). Every
 * boundary of the synthetic day falls on a whole minute, so an instant that
 * does not (even by a fraction of a millisecond) is printed with seconds,
 * e.g. "12:00:29.000", and cannot match an expected "HH:MM": comparisons
 * through this function are exact, not to the nearest minute.
 */
export function clockRange(iv: Interval): string {
  const DAY_MS = 24 * HOUR_MS;
  const pad = (n: number) => String(n).padStart(2, '0');
  const clock = (ms: number) => {
    const t = (((ms + 6 * HOUR_MS) % DAY_MS) + DAY_MS) % DAY_MS;
    const hhmm = `${pad(Math.floor(t / HOUR_MS))}:${pad(Math.floor((t % HOUR_MS) / 60_000))}`;
    const rest = t % 60_000;
    return rest === 0 ? hhmm : `${hhmm}:${(rest / 1000).toFixed(3).padStart(6, '0')}`;
  };
  return `${clock(iv.startMs)}–${clock(iv.endMs)}`;
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Rahu Kaal, Sunday first (eighth parts of the day: Sun 8, Mon 2, Tue 7, Wed 5, Thu 6, Fri 4, Sat 3). */
export const RAHU_KAAL_12H = ['16:30–18:00', '07:30–09:00', '15:00–16:30', '12:00–13:30', '13:30–15:00', '10:30–12:00', '09:00–10:30'];

/** Yamaganda, Sunday first (parts 5, 4, 3, 2, 1, 7, 6). */
export const YAMAGANDA_12H = ['12:00–13:30', '10:30–12:00', '09:00–10:30', '07:30–09:00', '06:00–07:30', '15:00–16:30', '13:30–15:00'];

/** Gulika Kaal, Sunday first (parts 7, 6, 5, 4, 3, 2, 1). */
export const GULIKA_12H = ['15:00–16:30', '13:30–15:00', '12:00–13:30', '10:30–12:00', '09:00–10:30', '07:30–09:00', '06:00–07:30'];

/**
 * Dur Muhurtam, Sunday first. Day muhurtas are 48 min from 06:00, night
 * muhurtas 48 min from 18:00. Derived from DUR_MUHURTAM in
 * src/panchang/tables.ts (Sun day 14; Mon day 9, 12; Tue day 4, night 7;
 * Wed day 8; Thu day 6, 12; Fri day 4, 9; Sat day 1, 2). They agree with the
 * weekday list commonly printed by Drik-style almanacs; that list could not be
 * fetched from a citable source here, so this is a pinned value.
 */
export const DUR_MUHURTAM_12H = [
  ['16:24–17:12'],
  ['12:24–13:12', '14:48–15:36'],
  ['08:24–09:12', '22:48–23:36'],
  ['11:36–12:24'],
  ['10:00–10:48', '14:48–15:36'],
  ['08:24–09:12', '12:24–13:12'],
  ['06:00–06:48', '06:48–07:36'],
];

/**
 * Fixed muhurtas (same every weekday): Abhijit = 8th day muhurta, Vijaya =
 * 11th day muhurta, Nishita = 8th night muhurta, Brahma = 14th muhurta of the
 * preceding night.
 */
export const MUHURTAS_12H = {
  'abhijit-muhurta': '11:36–12:24',
  'vijaya-muhurta': '14:00–14:48',
  'nishita-muhurta': '23:36–00:24',
  'brahma-muhurta': '04:24–05:12',
} as const;

/** Choghadiya names of the first day and first night part, Sunday first (the standard published table). */
export const CHOGHADIYA_DAY_START = ['udveg', 'amrit', 'rog', 'labh', 'shubh', 'char', 'kaal'];
export const CHOGHADIYA_NIGHT_START = ['shubh', 'char', 'kaal', 'udveg', 'amrit', 'rog', 'labh'];

export interface MonthExpectation {
  date: string;
  amanta: { key: string; adhika: boolean };
  purnimanta: { key: string; adhika: boolean };
  kshaya: boolean;
}

/**
 * Lunar months around the kshaya month of 1982–83 at New Delhi, as the
 * engine computes them (engine-pinned; not checked against a printed
 * 1982–83 almanac). The amanta month from the new moon of 1983-01-14 10:37
 * IST to that of 1983-02-13 06:01 IST contains two sankrantis (Makara and
 * Kumbha), so it is flagged kshaya and named Pausha; it sits between Adhika
 * Ashwin 1982 and Adhika Phalguna 1983.
 */
export const KSHAYA_1982_83: MonthExpectation[] = [
  { date: '1982-10-01', amanta: { key: 'ashwin', adhika: true }, purnimanta: { key: 'ashwin', adhika: true }, kshaya: false },
  { date: '1983-01-13', amanta: { key: 'margashirsha', adhika: false }, purnimanta: { key: 'pausha', adhika: false }, kshaya: false },
  { date: '1983-01-20', amanta: { key: 'pausha', adhika: false }, purnimanta: { key: 'pausha', adhika: false }, kshaya: true },
  { date: '1983-02-05', amanta: { key: 'pausha', adhika: false }, purnimanta: { key: 'magha', adhika: false }, kshaya: true },
  { date: '1983-02-20', amanta: { key: 'phalguna', adhika: true }, purnimanta: { key: 'phalguna', adhika: true }, kshaya: false },
  { date: '1983-03-20', amanta: { key: 'phalguna', adhika: false }, purnimanta: { key: 'phalguna', adhika: false }, kshaya: false },
];

/**
 * Purnimanta order around an adhika month (New Delhi): nija Krishna paksha →
 * Adhika (Shukla, Krishna) → nija Shukla paksha → next month. North-Indian
 * Sawan 2023 therefore ran 4 Jul – 31 Aug with Adhika Shravana from 18 Jul to
 * 16 Aug (audit CALC-1). Expected values follow that published order; they
 * are not a stored almanac fixture.
 */
export const PURNIMANTA_AROUND_ADHIKA: Array<Omit<MonthExpectation, 'kshaya'>> = [
  { date: '2023-07-10', amanta: { key: 'ashadha', adhika: false }, purnimanta: { key: 'shravana', adhika: false } },
  { date: '2023-07-18', amanta: { key: 'shravana', adhika: true }, purnimanta: { key: 'shravana', adhika: true } },
  { date: '2023-08-02', amanta: { key: 'shravana', adhika: true }, purnimanta: { key: 'shravana', adhika: true } },
  { date: '2023-08-10', amanta: { key: 'shravana', adhika: true }, purnimanta: { key: 'shravana', adhika: true } },
  { date: '2023-08-16', amanta: { key: 'shravana', adhika: true }, purnimanta: { key: 'shravana', adhika: true } },
  { date: '2023-08-17', amanta: { key: 'shravana', adhika: false }, purnimanta: { key: 'shravana', adhika: false } },
  // Full moon 2023-08-31 07:05 IST falls after sunrise, so 31 Aug is still Shukla Purnima.
  { date: '2023-08-31', amanta: { key: 'shravana', adhika: false }, purnimanta: { key: 'shravana', adhika: false } },
  { date: '2023-09-01', amanta: { key: 'shravana', adhika: false }, purnimanta: { key: 'bhadrapada', adhika: false } },
  { date: '2023-09-14', amanta: { key: 'shravana', adhika: false }, purnimanta: { key: 'bhadrapada', adhika: false } },
  { date: '2026-05-10', amanta: { key: 'vaishakha', adhika: false }, purnimanta: { key: 'jyeshtha', adhika: false } },
  { date: '2026-05-25', amanta: { key: 'jyeshtha', adhika: true }, purnimanta: { key: 'jyeshtha', adhika: true } },
  { date: '2026-06-01', amanta: { key: 'jyeshtha', adhika: true }, purnimanta: { key: 'jyeshtha', adhika: true } },
  { date: '2026-06-10', amanta: { key: 'jyeshtha', adhika: true }, purnimanta: { key: 'jyeshtha', adhika: true } },
  { date: '2026-06-15', amanta: { key: 'jyeshtha', adhika: true }, purnimanta: { key: 'jyeshtha', adhika: true } },
  { date: '2026-06-16', amanta: { key: 'jyeshtha', adhika: false }, purnimanta: { key: 'jyeshtha', adhika: false } },
  { date: '2026-07-05', amanta: { key: 'jyeshtha', adhika: false }, purnimanta: { key: 'ashadha', adhika: false } },
];

/**
 * Navamsa sign by the classical counting rule (Brihat Parashara Hora
 * Shastra): movable signs count from themselves, fixed signs from the 9th,
 * dual signs from the 5th.
 */
export function classicalNavamsaSign(lon: number): RashiKey {
  const sign = Math.floor(lon / 30);
  const part = Math.floor((lon % 30) / (30 / 9));
  const start = [0, 8, 4][sign % 3]!;
  return RASHI_KEYS[(sign + start + part) % 12]!;
}

// ---------------------------------------------------------------------------
// Muhurat planner: Brahma Muhurta inside the search span (audit CALC-3)

/**
 * The planner searches sunrise → next sunrise; the Brahma Muhurta inside that
 * span is the 14th of the 15 muhurtas of the day's own night (sunset → next
 * sunrise). Outside the polar regions it is the Brahma Muhurta the next
 * date's Panchang lists. At Vardø on 2026-05-14 the night (23:46:35 →
 * 23:56:14) ends on the same civil date and 05-15 has no sunrise, so the
 * planner slices that night itself. Engine-pinned values (test/muhurat.test.ts).
 */
export const BRAHMA_IN_SPAN = {
  delhi: {
    startDate: '2026-01-15',
    days: 14,
    location: { latitude: 28.6139, longitude: 77.209 },
    timeZone: 'Asia/Kolkata',
    /** 2026-01-15's span (07:14:58 → 07:14:51 next day) holds 2026-01-16's Brahma Muhurta. */
    first: ['2026-01-16T05:27:02+05:30', '2026-01-16T06:20:56+05:30'],
  },
  vardo: {
    date: '2026-05-14',
    location: { latitude: 70.3705, longitude: 31.1107 },
    timeZone: 'Europe/Oslo',
    night: ['2026-05-14T23:46:35+02:00', '2026-05-14T23:56:14+02:00'],
    credited: ['2026-05-14T23:54:57+02:00', '2026-05-14T23:55:35+02:00'],
  },
} as const;

/**
 * The Brahma Muhurta a planner result credits on one date, as [first
 * segment start, last segment end], and whether its segments join up; null
 * when nothing is credited.
 */
export function creditedBrahma(r: MuhuratResult, date: string): { range: [string, string]; contiguous: boolean } | null {
  const segments = r.windows
    .filter((w) => w.date === date)
    .flatMap((w) => w.segments)
    .filter((s) => s.factors.some((f) => f.kind === 'period' && f.key === 'brahma-muhurta'));
  if (segments.length === 0) return null;
  return {
    range: [segments[0]!.start, segments.at(-1)!.end],
    contiguous: segments.every((s, i) => i === 0 || s.start === segments[i - 1]!.end),
  };
}

/** Planner criteria that filter nothing (every minute qualifies). */
export const OPEN_CRITERIA: Partial<MuhuratCriteria> = { avoidPeriods: [], choghadiyaQualities: [], localTimeWindow: null, excludeTithis: [], minDurationMinutes: 1 };

/**
 * BRAHMA_IN_SPAN.delhi with Brahma Muhurta preferred: for every searched
 * date, the credited Brahma Muhurta next to the one the next date's Panchang
 * lists.
 */
export function brahmaInSpanDelhi() {
  const D = BRAHMA_IN_SPAN.delhi;
  const result = findMuhurat({ startDate: D.startDate, days: D.days, location: D.location, timeZone: D.timeZone, criteria: { ...OPEN_CRITERIA, preferPeriods: ['brahma-muhurta'] } });
  const days = Array.from({ length: D.days }, (_, i) => addDays(D.startDate, i)).map((date) => {
    const nextPanchang = computePanchang({ date: addDays(date, 1), location: D.location, timeZone: D.timeZone });
    const bm = nextPanchang.periods.find((x) => x.key === 'brahma-muhurta');
    return { date, credited: creditedBrahma(result, date), nextBrahma: bm ? [bm.start, bm.end] : null, nextPanchang };
  });
  return { result, days };
}

/**
 * BRAHMA_IN_SPAN.vardo with Brahma Muhurta preferred: the credited Brahma
 * Muhurta, the day's own night and the 14th of its 15 parts.
 */
export function brahmaInSpanVardo() {
  const V = BRAHMA_IN_SPAN.vardo;
  const result = findMuhurat({ startDate: V.date, days: 1, location: V.location, timeZone: V.timeZone, criteria: { ...OPEN_CRITERIA, preferPeriods: ['brahma-muhurta'] } });
  const b = hinduDayBounds(V.date, V.timeZone, V.location);
  const night = [b.sunset, b.nextSunrise].map((x) => (x === null ? null : toLocalIso(x, V.timeZone)));
  const own = b.sunset !== null && b.nextSunrise !== null ? brahmaMuhurta(b.sunset, b.nextSunrise) : null;
  return {
    result,
    credited: creditedBrahma(result, V.date),
    night,
    ownNight: own ? [toLocalIso(own.startMs, V.timeZone), toLocalIso(own.endMs, V.timeZone)] : null,
  };
}

// ---------------------------------------------------------------------------
// Samvat and month taken at sunrise (audit CALC-9)

/**
 * New Delhi, 2026-03-19: Amavasya at sunrise; Chaitra Shukla Pratipada starts
 * at the new moon (USNO 01:23 UT = 06:53 IST, usno-moon-phases.json) and ends
 * before the next sunrise, so it is kshaya. Month and samvat are taken at
 * sunrise, so they change on 03-20. Published calendars are said to mark
 * 19 Mar 2026 as the New Year; that observance rule is not applied (PAN-17).
 * Engine-pinned (test/panchang.test.ts).
 */
export const KSHAYA_PRATIPADA_2026 = {
  date: '2026-03-19',
  tithiNumbers: [30, 1, 2],
  /** Start of Pratipada to the minute. */
  pratipadaStart: '2026-03-19T06:53',
  /** Pratipada starts after this date's sunrise and ends before its next sunrise. */
  pratipadaKshaya: true,
  amanta: { key: 'phalguna', adhika: false },
  samvat: { vikram: 2082, shaka: 1947 },
  next: {
    date: '2026-03-20',
    tithi: { key: 'dwitiya', paksha: 'shukla' },
    amanta: { key: 'chaitra', adhika: false },
    samvat: { vikram: 2083, shaka: 1948 },
  },
};

/** The facts KSHAYA_PRATIPADA_2026 pins, read from two consecutive Panchangs. */
export function kshayaPratipadaFacts(p: Panchang, next: Panchang): typeof KSHAYA_PRATIPADA_2026 {
  const pratipada = p.tithi[1]!;
  return {
    date: p.date,
    tithiNumbers: p.tithi.map((t) => t.number),
    pratipadaStart: pratipada.start.slice(0, 16),
    pratipadaKshaya:
      Date.parse(pratipada.start) > Date.parse(p.sun.sunrise!) && Date.parse(pratipada.end) < Date.parse(p.sun.nextSunrise!),
    amanta: p.lunarMonth.amanta,
    samvat: p.samvat,
    next: {
      date: next.date,
      tithi: { key: next.tithi[0]!.key, paksha: next.tithi[0]!.paksha },
      amanta: next.lunarMonth.amanta,
      samvat: next.samvat,
    },
  };
}

// ---------------------------------------------------------------------------
// Kundli warnings (audit CALC-5, CALC-12)

const DELHI: GeoLocation = { latitude: 28.6139, longitude: 77.209 };
const MUMBAI: GeoLocation = { latitude: 19.076, longitude: 72.8777 };
const LONDON: GeoLocation = { latitude: 51.5074, longitude: -0.1278 };
const NEW_YORK: GeoLocation = { latitude: 40.7128, longitude: -74.006 };

/** The Kundli test chart: New Delhi, 2000-01-01 12:00 IST. */
export const KUNDLI_BASE: KundliInput = { date: '2000-01-01', time: '12:00', timeZone: 'Asia/Kolkata', location: DELHI };

export interface WarningCase {
  label: string;
  input: KundliInput;
  /** Whether the warning must be raised. */
  flagged: boolean;
}

/** Zones of HISTORICAL_LOCAL_TIME without their aliases. */
const SOUTH_ASIAN_ZONES = ['Asia/Kolkata', 'Asia/Dhaka', 'Asia/Karachi', 'Asia/Colombo', 'Asia/Kathmandu', 'Asia/Thimphu', 'Asia/Yangon'];

/**
 * 'historical-local-time' (audit CALC-5). South Asian zones: flagged before
 * 1956-01-01 (the end of the tz database's "half a century" of city times),
 * not from that date. Anywhere: flagged while the tz database gives local
 * mean time (Europe/London until 1847-12-01, America/New_York until
 * 1883-11-18); never in fixed-offset zones. Engine-pinned (test/kundli.test.ts).
 */
export const HISTORICAL_LOCAL_TIME_CASES: { southAsia: WarningCase[]; localMeanTime: WarningCase[] } = {
  southAsia: [
    // Audit example: the tz database reads Mumbai 1950 as IST (+05:30); Bombay Time (about +04:51) may have been in use.
    { label: 'Mumbai 1950-03-10 07:30', input: { ...KUNDLI_BASE, date: '1950-03-10', time: '07:30', location: MUMBAI }, flagged: true },
    ...[...SOUTH_ASIAN_ZONES, 'Asia/Calcutta', 'Asia/Rangoon'].map((timeZone) => ({
      label: `${timeZone} 1955-12-31 23:59`,
      input: { ...KUNDLI_BASE, timeZone, date: '1955-12-31', time: '23:59' },
      flagged: true,
    })),
    ...SOUTH_ASIAN_ZONES.map((timeZone) => ({
      label: `${timeZone} 1956-01-01 00:00`,
      input: { ...KUNDLI_BASE, timeZone, date: '1956-01-01', time: '00:00' },
      flagged: false,
    })),
    { label: 'New Delhi 1943-06-01 12:00 (+06:30 war time)', input: { ...KUNDLI_BASE, date: '1943-06-01' }, flagged: true },
  ],
  localMeanTime: [
    { label: 'London 1840-06-01 12:00', input: { ...KUNDLI_BASE, timeZone: 'Europe/London', location: LONDON, date: '1840-06-01' }, flagged: true },
    { label: 'New York 1880-06-01 12:00', input: { ...KUNDLI_BASE, timeZone: 'America/New_York', location: NEW_YORK, date: '1880-06-01' }, flagged: true },
    { label: 'London 1900-06-01 12:00', input: { ...KUNDLI_BASE, timeZone: 'Europe/London', location: LONDON, date: '1900-06-01' }, flagged: false },
    { label: 'New York 1900-06-01 12:00', input: { ...KUNDLI_BASE, timeZone: 'America/New_York', location: NEW_YORK, date: '1900-06-01' }, flagged: false },
    { label: 'UTC 1840-06-01 12:00', input: { ...KUNDLI_BASE, timeZone: 'UTC', date: '1840-06-01' }, flagged: false },
  ],
};

/** Cases whose 'historical-local-time' warning differs from the expected one (empty when all agree). */
export function historicalLocalTimeMismatches(cases: WarningCase[]): string[] {
  return cases
    .filter((c) => computeKundli(c.input).warnings.includes('historical-local-time') !== c.flagged)
    .map((c) => `${c.label}: expected ${c.flagged ? 'flagged' : 'not flagged'}`);
}

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * 'navamsa-ascendant-sensitive' (audit CALC-12) on the test chart. 12:00:
 * ascendant Meena 13°11′21″, 8′39″ short of the navamsa boundary at 13°20′,
 * so the D9 lagna is Tula and Vrishchika from 12:01. 00:07: Kanya 11°36′45″,
 * D9 Mesha from 00:02 to 00:12. Engine-pinned (test/kundli.test.ts).
 */
export const NAVAMSA_SENSITIVITY: {
  flagged: NavamsaCase;
  steady: NavamsaCase;
  /** Every minute from 2000-01-01 23:50 to 2000-01-02 01:50 (Kanya, then Tula rising). */
  scan: { fromMinute: number; minutes: number };
} = {
  // BPHS: Meena, a dual sign, counts from the 5th sign, so its 4th and 5th navamsas are Tula and
  // Vrishchika. The D1 sign stays Meena for ±10 minutes, so only the navamsa warning is raised.
  flagged: { time: '12:00', rashi: 'meena', degreeRange: [13, 13 + 1 / 3], d9: 'tula', neighbours: { '12:01': 'vrishchika' }, warnings: ['navamsa-ascendant-sensitive'] },
  // Kanya's navamsa 10°–13°20′ is Mesha; Kanya rises slowly here (about 13′ a minute).
  steady: {
    time: '00:07',
    rashi: 'kanya',
    degreeRange: [10, 13 + 1 / 3],
    d9: 'mesha',
    neighbours: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [hm(i + 2), 'mesha'])),
    warnings: [],
  },
  scan: { fromMinute: 23 * 60 + 50, minutes: 121 },
};

export interface NavamsaCase {
  time: string;
  rashi: RashiKey;
  /** The ascendant's degree within the sign lies strictly inside this range. */
  degreeRange: [number, number];
  d9: RashiKey;
  /** D9 lagna at other times of the same date. */
  neighbours: Record<string, RashiKey>;
  warnings: string[];
}

/** One NAVAMSA_SENSITIVITY case on the test chart: engine facts and their differences from the pinned values. */
export function navamsaCaseCheck(kind: 'flagged' | 'steady') {
  const e = NAVAMSA_SENSITIVITY[kind];
  const k = computeKundli({ ...KUNDLI_BASE, time: e.time });
  const asc = k.ascendant!;
  const neighbours = Object.fromEntries(Object.keys(e.neighbours).map((t) => [t, computeKundli({ ...KUNDLI_BASE, time: t }).navamsa.ascendant]));
  const mismatches = [
    asc.rashi !== e.rashi && `ascendant ${asc.rashi}, expected ${e.rashi}`,
    !(asc.degreeInSign > e.degreeRange[0] && asc.degreeInSign < e.degreeRange[1]) && `ascendant ${asc.dms} outside ${e.degreeRange.join('°–')}°`,
    k.navamsa.ascendant !== e.d9 && `D9 lagna ${k.navamsa.ascendant}, expected ${e.d9}`,
    ...Object.entries(e.neighbours).map(([t, d9]) => neighbours[t] !== d9 && `D9 lagna at ${t} ${neighbours[t]}, expected ${d9}`),
    JSON.stringify(k.warnings) !== JSON.stringify(e.warnings) && `warnings ${JSON.stringify(k.warnings)}, expected ${JSON.stringify(e.warnings)}`,
  ].filter((x): x is string => typeof x === 'string');
  return { rashi: asc.rashi, dms: asc.dms, d9: k.navamsa.ascendant, neighbours, warnings: k.warnings, mismatches };
}

/**
 * Over NAVAMSA_SENSITIVITY.scan, minute by minute: the warning must be raised
 * exactly when the D9 lagna at a whole minute 1 to 5 minutes away differs
 * from the one at the minute itself.
 */
export function navamsaWarningScan(): { checked: number; flagged: number; mismatches: string[] } {
  const { fromMinute, minutes } = NAVAMSA_SENSITIVITY.scan;
  const day = (m: number): KundliInput => ({ ...KUNDLI_BASE, date: m < 24 * 60 ? '2000-01-01' : '2000-01-02', time: hm(m % (24 * 60)) });
  const sign = new Map<number, string | null>();
  for (let m = fromMinute - 5; m < fromMinute + minutes + 5; m++) sign.set(m, computeKundli(day(m)).navamsa.ascendant);
  let flagged = 0;
  const mismatches: string[] = [];
  for (let m = fromMinute; m < fromMinute + minutes; m++) {
    const expected = [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5].some((d) => sign.get(m + d) !== sign.get(m));
    const got = computeKundli(day(m)).warnings.includes('navamsa-ascendant-sensitive');
    if (got !== expected) mismatches.push(`${hm(m % (24 * 60))}: ${got ? 'flagged' : 'not flagged'}`);
    if (got) flagged++;
  }
  return { checked: minutes, flagged, mismatches };
}
