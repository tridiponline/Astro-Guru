/**
 * Expected values for the traditional time-division tables, on a synthetic
 * 12-hour day (sunrise 06:00, sunset 18:00, next sunrise 06:00). Shared by
 * test/panchang.test.ts and the calculation verification register.
 *
 * These are "pinned" values: the familiar weekday clock times that almanacs
 * print for a 12-hour day. No citable edition is stored in the repository
 * (see the source notes in src/panchang/tables.ts and
 * docs/CALCULATION_VERIFICATION.md).
 */
import type { DayBoundaries, Interval } from '../../src/panchang/periods';
import { RASHI_KEYS, type RashiKey } from '../../src/panchang/tables';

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
