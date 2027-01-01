/**
 * Property test of the Muhurat planner against a brute-force oracle (audit
 * TEST-5).
 *
 * The oracle decides, for one instant, whether it satisfies every criterion.
 * It reads only the engine's Panchang output (periods, Choghadiya, tithi and
 * nakshatra lists, sunrise, weekday) and the local clock as Intl formats it. It
 * uses none of the planner's interval arithmetic and not Luxon's local-time
 * conversion, which the planner's clock windows use.
 *
 * Each Hindu day (sunrise to next sunrise, the planner's rule `hindu-day`) is
 * sampled every STEP_MS (1 min). A run is a maximal sequence of consecutive
 * allowed samples, from sample a to sample b. Inside a day, every stretch that
 * a criterion disallows is at least one step long: periods and Choghadiya
 * parts are checked in `oracleDay`, tithis and nakshatras last hours, and
 * clock-window gaps begin and end on multiples of 5 minutes of clock time, as
 * do the clock changes in these zones. So no run of samples bridges two
 * allowed stretches: each run is exactly one allowed stretch, which starts in
 * (a − STEP_MS, a] and ends in (b, b + STEP_MS]. An allowed stretch shorter
 * than one step may hold no sample, but it is also shorter than any minimum
 * length (at least 1 min).
 *
 * This one step is the only boundary tolerance:
 * - completeness: every run with b − a ≥ the minimum length lies inside a
 *   returned window whose start and end are within one step of the run's;
 * - soundness: every returned window matches a run in the same way, and lasts
 *   at least the minimum length.
 * Both window edges are also checked to the second, the engine's rounding,
 * with the oracle itself: the instant at a window's start is allowed and the
 * second before it is not; the last second inside the window is allowed and
 * the instant at its end is not (unless the edge is the day's sunrise or next
 * sunrise). Each segment's Choghadiya, tithi, nakshatra, credited periods and
 * score are checked on the same grid.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  addDays,
  computePanchang,
  findMuhurat,
  offsetMinutes,
  NAKSHATRA_KEYS,
  PERIOD_KEYS,
  VARA_KEYS,
  type MuhuratCriteria,
  type MuhuratResult,
  type MuhuratSkipReason,
  type NakshatraKey,
  type Panchang,
  type Quality,
} from '../src';

const STEP_MS = 60_000;
const SECOND = 1000;

/**
 * Places outside the polar regions (every date has a sunrise, a sunset and a
 * next sunrise), with different UTC offsets and daylight-saving rules: New
 * York and London change at 02:00 and 01:00 local time, Sydney in the other
 * half of the year, Santiago at midnight, Lord Howe Island by 30 minutes,
 * Chatham is +12:45, Kathmandu +05:45, and Reykjavik (64° N) has nights of
 * about 3 hours in June and sunsets after midnight.
 *
 * Not included: a zone whose clocks go back across midnight (America/Havana,
 * 01:00 → 00:00). There the Panchang's consecutive days can miss each other
 * by a second on that date, a day-boundary issue outside the planner that is
 * recorded in docs/AUDIT_PHASE2.md (TEST-5).
 */
const PLACES = [
  { name: 'Delhi', location: { latitude: 28.6139, longitude: 77.209 }, timeZone: 'Asia/Kolkata' },
  { name: 'New York', location: { latitude: 40.7128, longitude: -74.006 }, timeZone: 'America/New_York' },
  { name: 'Sydney', location: { latitude: -33.8688, longitude: 151.2093 }, timeZone: 'Australia/Sydney' },
  { name: 'London', location: { latitude: 51.5074, longitude: -0.1278 }, timeZone: 'Europe/London' },
  { name: 'Kathmandu', location: { latitude: 27.7172, longitude: 85.324 }, timeZone: 'Asia/Kathmandu' },
  { name: 'Reykjavik', location: { latitude: 64.1466, longitude: -21.9426 }, timeZone: 'Atlantic/Reykjavik' },
  { name: 'Santiago', location: { latitude: -33.4489, longitude: -70.6693 }, timeZone: 'America/Santiago' },
  { name: 'Lord Howe', location: { latitude: -31.5553, longitude: 159.0821 }, timeZone: 'Australia/Lord_Howe' },
  { name: 'Chatham', location: { latitude: -43.9535, longitude: -176.5597 }, timeZone: 'Pacific/Chatham' },
] as const;
type Place = (typeof PLACES)[number];

const FIRST_DATE = '2020-01-01';
const SPAN_DAYS = 3650;

/** Civil dates in the test range on which the zone's UTC offset changes (daylight saving). */
const offsetChangeDates = new Map<string, string[]>();
function changeDates(timeZone: string): string[] {
  let dates = offsetChangeDates.get(timeZone);
  if (!dates) {
    dates = [];
    // The offset at 12:00 UTC of each date, compared with the day before: close enough to pick start dates.
    let before = offsetMinutes(Date.parse(`${FIRST_DATE}T12:00:00Z`), timeZone);
    for (let i = 1; i < SPAN_DAYS; i++) {
      const d = addDays(FIRST_DATE, i);
      const now = offsetMinutes(Date.parse(`${d}T12:00:00Z`), timeZone);
      if (now !== before) dates.push(d);
      before = now;
    }
    offsetChangeDates.set(timeZone, dates);
  }
  return dates;
}

const panchangCache = new Map<string, Panchang>();
function panchangFor(place: Place, date: string): Panchang {
  const key = `${place.name}|${date}`;
  let p = panchangCache.get(key);
  if (!p) {
    p = computePanchang({ date, location: place.location, timeZone: place.timeZone });
    panchangCache.set(key, p);
  }
  return p;
}

const clockFormats = new Map<string, Intl.DateTimeFormat>();
/** Local clock reading "HH:MM:SS" (Intl, independent of the planner's Luxon conversion). */
function clockAt(t: number, timeZone: string): string {
  let f = clockFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    clockFormats.set(timeZone, f);
  }
  return f.format(t);
}

/** Clock window [start, end), crossing midnight when end ≤ start. "HH:MM:SS" ≥ "HH:MM" compares correctly as strings. */
function inClockWindow(local: string, w: { start: string; end: string }): boolean {
  return w.end <= w.start ? local >= w.start || local < w.end : local >= w.start && local < w.end;
}

interface Timed<K extends string = string> {
  key: K;
  s: number;
  e: number;
}
const timed = <T extends { key: string; start: string; end: string }>(xs: T[]) => xs.map((x) => ({ ...x, s: Date.parse(x.start), e: Date.parse(x.end) }));
const at = <T extends Timed>(xs: T[], t: number) => xs.filter((x) => x.s <= t && t < x.e);
function one<T extends Timed>(xs: T[], t: number, what: string): T {
  const found = at(xs, t);
  if (found.length !== 1) throw new Error(`${found.length} ${what} at ${new Date(t).toISOString()}`);
  return found[0]!;
}

/** What the oracle knows about one Hindu day. */
interface OracleDay {
  date: string;
  skipped: MuhuratSkipReason | null;
  p: Panchang;
  sunrise: number;
  nextSunrise: number;
  allowed: (t: number) => boolean;
  /** Attributes a window's segment must show at t. */
  facts: (t: number) => { choghadiya: string; tithi: number; nakshatra: NakshatraKey; periods: string[]; auspiciousChoghadiya: boolean };
}

function oracleDay(place: Place, date: string, c: MuhuratCriteria): OracleDay {
  const p = panchangFor(place, date);
  const sunrise = p.sun.sunrise ? Date.parse(p.sun.sunrise) : NaN;
  const nextSunrise = p.sun.nextSunrise ? Date.parse(p.sun.nextSunrise) : NaN;
  const base = { date, p, sunrise, nextSunrise, allowed: () => false, facts: () => { throw new Error('skipped day'); } };
  // The places are outside the polar regions.
  expect(p.warnings, date).toEqual([]);
  if (c.excludeWeekdays.includes(p.vara.key)) return { ...base, skipped: 'weekday-excluded' };
  // The day's periods: this date's Panchang, except Brahma Muhurta, which is the one of the day's
  // own night. The next date begins at this day's next sunrise (the same instant) and lists it.
  const next = panchangFor(place, addDays(date, 1));
  expect(next.sun.sunrise).toBe(p.sun.nextSunrise);
  const periods = timed([...p.periods.filter((x) => x.key !== 'brahma-muhurta'), ...next.periods.filter((x) => x.key === 'brahma-muhurta')]);
  const avoided = periods.filter((x) => (c.avoidPeriods as string[]).includes(x.key));
  const preferred = periods.filter((x) => x.note !== 'not-observed-on-wednesday' && (c.preferPeriods as string[]).includes(x.key));
  const choghadiya = timed(p.choghadiya);
  const tithi = timed(p.tithi);
  const nakshatra = timed(p.nakshatra);
  const qualities = new Set<Quality>(c.choghadiyaQualities);
  const restrictQuality = qualities.size > 0 && qualities.size < 3;
  // The sampling argument (see the top of the file): disallowing periods and parts last at least a step.
  for (const x of [...avoided, ...(restrictQuality ? choghadiya : [])]) expect(x.e - x.s, `${x.key} on ${date}`).toBeGreaterThanOrEqual(STEP_MS);

  const allowed = (t: number): boolean => {
    if (!(t >= sunrise && t < nextSunrise)) return false;
    if (at(avoided, t).length > 0) return false;
    if (restrictQuality && !qualities.has(one(choghadiya, t, 'choghadiya').quality)) return false;
    if (c.localTimeWindow && !inClockWindow(clockAt(t, place.timeZone), c.localTimeWindow)) return false;
    if (c.excludeTithis.includes(one(tithi, t, 'tithi').number)) return false;
    const n = one(nakshatra, t, 'nakshatra').key;
    if (c.includeNakshatras.length > 0 && !c.includeNakshatras.includes(n)) return false;
    return !c.excludeNakshatras.includes(n);
  };
  const facts = (t: number) => {
    const ch = one(choghadiya, t, 'choghadiya');
    return {
      choghadiya: ch.key,
      auspiciousChoghadiya: ch.quality === 'auspicious',
      tithi: one(tithi, t, 'tithi').number,
      nakshatra: one(nakshatra, t, 'nakshatra').key,
      periods: at(preferred, t).map((x) => x.key).sort(),
    };
  };
  return { date, skipped: null, p, sunrise, nextSunrise, allowed, facts };
}

/** Maximal runs of allowed samples [a, b] on the day's grid sunrise + k·STEP_MS. */
function sampledRuns(day: OracleDay): Array<{ a: number; b: number }> {
  const runs: Array<{ a: number; b: number }> = [];
  let open: { a: number; b: number } | null = null;
  for (let t = day.sunrise; t < day.nextSunrise; t += STEP_MS) {
    if (day.allowed(t)) {
      if (open) open.b = t;
      else open = { a: t, b: t };
    } else if (open) {
      runs.push(open);
      open = null;
    }
  }
  if (open) runs.push(open);
  return runs;
}

function checkAgainstOracle(place: Place, startDate: string, days: number, c: MuhuratCriteria, r: MuhuratResult) {
  const minMs = c.minDurationMinutes * 60_000;
  const expectedSkips: MuhuratResult['skippedDays'] = [];
  const windowsSeen = new Set<MuhuratResult['windows'][number]>();
  let previousEnd = -Infinity;
  for (const w of r.windows) {
    expect(Date.parse(w.start), 'windows in order, disjoint').toBeGreaterThanOrEqual(previousEnd);
    previousEnd = Date.parse(w.end);
  }

  for (let i = 0; i < days; i++) {
    const date = addDays(startDate, i);
    const day = oracleDay(place, date, c);
    const windows = r.windows.filter((w) => w.date === date);
    if (day.skipped) {
      expectedSkips.push({ date, reason: day.skipped });
      expect(windows).toEqual([]);
      continue;
    }
    const runs = sampledRuns(day);
    const matches = (w: (typeof windows)[number], run: { a: number; b: number }) => {
      const ws = Date.parse(w.start);
      const we = Date.parse(w.end);
      return ws > run.a - STEP_MS && ws <= run.a && we > run.b && we <= run.b + STEP_MS;
    };
    // Completeness: every run that is certainly long enough is reported as one window.
    for (const run of runs) {
      const label = `${place.name} ${date}: allowed ${new Date(run.a).toISOString()}–${new Date(run.b).toISOString()}`;
      const w = windows.find((x) => matches(x, run));
      if (run.b - run.a >= minMs) {
        expect(w, `${label} (${(run.b - run.a) / 60_000} min ≥ ${c.minDurationMinutes}) is not in a window`).toBeDefined();
      }
      if (!w) {
        // Not reported: it must not be certainly long enough, and no window may overlap it.
        const overlapping = windows.filter((x) => Date.parse(x.start) <= run.b && Date.parse(x.end) > run.a);
        expect(overlapping.map((x) => [x.start, x.end]), `${label} overlapped by a window that does not match it`).toEqual([]);
      }
    }
    // Soundness: every window is one run, within one step, and long enough.
    for (const w of windows) {
      windowsSeen.add(w);
      const ws = Date.parse(w.start);
      const we = Date.parse(w.end);
      const label = `${place.name} window ${w.start}–${w.end}`;
      expect(
        runs.filter((run) => matches(w, run)).length,
        `${label} is not one allowed stretch (runs: ${runs.map((x) => `${new Date(x.a).toISOString()}–${new Date(x.b).toISOString()}`).join(', ')})`,
      ).toBe(1);
      expect(we - ws, label).toBeGreaterThanOrEqual(minMs);
      // Exact edges, to the engine's second.
      expect(day.allowed(ws), `${label}: start allowed`).toBe(true);
      if (ws !== day.sunrise) expect(day.allowed(ws - SECOND), `${label}: second before the start not allowed`).toBe(false);
      expect(day.allowed(we - SECOND), `${label}: last second allowed`).toBe(true);
      if (we !== day.nextSunrise) expect(day.allowed(we), `${label}: end not allowed`).toBe(false);
      // The window's own facts.
      expect(w.vara).toBe(day.p.vara.key);
      expect(w.durationMinutes).toBe(Math.round((we - ws) / 60_000));
      expect(w.bestScore).toBe(Math.max(...w.segments.map((s) => s.score)));
      expect(w.segments[0]!.start).toBe(w.start);
      expect(w.segments.at(-1)!.end).toBe(w.end);
      for (let k = 1; k < w.segments.length; k++) expect(w.segments[k]!.start).toBe(w.segments[k - 1]!.end);
      // Each segment is uniform: the oracle sees the segment's attributes at its start, its last
      // second and on the sampling grid inside it.
      for (const s of w.segments) {
        const ss = Date.parse(s.start);
        const se = Date.parse(s.end);
        expect(se, `${label}: empty segment`).toBeGreaterThan(ss);
        const probes = [ss, se - SECOND];
        for (let t = day.sunrise + Math.ceil((ss - day.sunrise) / STEP_MS) * STEP_MS; t < se; t += STEP_MS) probes.push(t);
        for (const t of probes) {
          const f = day.facts(t);
          const where = `${label} segment ${s.start}–${s.end} at ${new Date(t).toISOString()}`;
          expect(s.choghadiya?.key, where).toBe(f.choghadiya);
          expect(s.tithi.number, where).toBe(f.tithi);
          expect(s.nakshatra, where).toBe(f.nakshatra);
          const credited = s.factors.filter((x) => x.kind === 'period').map((x) => x.key).sort();
          expect(credited, where).toEqual(f.periods);
          expect(s.factors.some((x) => x.kind === 'choghadiya'), where).toBe(f.auspiciousChoghadiya);
          expect(s.score).toBe(s.factors.length);
        }
      }
    }
  }
  expect(r.skippedDays).toEqual(expectedSkips);
  // Every window belongs to one of the searched days.
  expect(windowsSeen.size).toBe(r.windows.length);
}

const QUALITIES: Quality[] = ['auspicious', 'neutral', 'inauspicious'];
const hhmm = fc.tuple(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 11 })).map(([h, m]) => `${String(h).padStart(2, '0')}:${String(m * 5).padStart(2, '0')}`);

/** A start date: anywhere in 2020–2029, or a day or two before a daylight-saving change in the place's zone. */
function startDateArb(place: Place): fc.Arbitrary<string> {
  const anyDate = fc.integer({ min: 0, max: SPAN_DAYS - 4 }).map((d) => addDays(FIRST_DATE, d));
  const changes = changeDates(place.timeZone);
  if (changes.length === 0) return anyDate;
  const nearChange = fc.tuple(fc.constantFrom(...changes), fc.integer({ min: 1, max: 2 })).map(([d, back]) => addDays(d, -back));
  return fc.oneof({ arbitrary: anyDate, weight: 3 }, { arbitrary: nearChange, weight: 1 });
}

/**
 * Criteria biased toward satisfiable ones (audit TEST-5: with the old
 * arbitraries about 69% of runs returned no window). Included nakshatras are
 * mostly ones that occur in the searched days, and short minimum lengths are
 * more likely than long ones. Choghadiya qualities may repeat, as the API
 * schema allows.
 */
function criteriaArb(present: NakshatraKey[]): fc.Arbitrary<MuhuratCriteria> {
  const include = fc.oneof(
    { arbitrary: fc.constant<NakshatraKey[]>([]), weight: 2 },
    {
      arbitrary: fc
        .tuple(fc.subarray(present, { minLength: 1 }), fc.subarray([...NAKSHATRA_KEYS], { maxLength: 3 }))
        .map(([a, b]) => [...new Set([...a, ...b])]),
      weight: 3,
    },
  );
  return fc.record({
    avoidPeriods: fc.subarray([...PERIOD_KEYS]).map((x) => [...x]),
    choghadiyaQualities: fc.array(fc.constantFrom(...QUALITIES), { maxLength: 3 }),
    localTimeWindow: fc.option(fc.record({ start: hhmm, end: hhmm }), { nil: null }),
    excludeTithis: fc.subarray(Array.from({ length: 30 }, (_, i) => i + 1), { maxLength: 8 }).map((x) => [...x]),
    includeNakshatras: include,
    excludeNakshatras: fc.subarray([...NAKSHATRA_KEYS], { maxLength: 3 }).map((x) => [...x]),
    excludeWeekdays: fc.subarray([...VARA_KEYS], { maxLength: 1 }).map((x) => [...x]),
    preferPeriods: fc.subarray(['abhijit-muhurta', 'vijaya-muhurta', 'brahma-muhurta'] as const).map((x) => [...x]),
    minDurationMinutes: fc.oneof({ arbitrary: fc.integer({ min: 1, max: 30 }), weight: 5 }, { arbitrary: fc.integer({ min: 31, max: 180 }), weight: 1 }),
  });
}

const caseArb = fc
  .constantFrom(...PLACES)
  .chain((place) => fc.record({ place: fc.constant(place), startDate: startDateArb(place), days: fc.integer({ min: 1, max: 3 }) }))
  .chain(({ place, startDate, days }) => {
    const present = [
      ...new Set(Array.from({ length: days }, (_, i) => panchangFor(place, addDays(startDate, i)).nakshatra.map((n) => n.key)).flat()),
    ];
    return criteriaArb(present).map((criteria) => ({ place, startDate, days, criteria }));
  });

const RUNS = 100;
/**
 * At least this share of runs must return a window. Measured: 82% (822 of
 * 1,000 runs, seeds 1–10); the old arbitraries gave 33%. Falling below 60% in
 * 100 runs at a true rate of 82% is more than 5 standard deviations away.
 */
const MIN_NON_EMPTY_SHARE = 0.6;

describe('Muhurat planner against a brute-force oracle (audit TEST-5)', () => {
  it('returns exactly the allowed stretches: complete and sound, to one sampling step, with exact edges', async () => {
    let runs = 0;
    let nonEmpty = 0;
    // fast-check 5 reports a failure by rejecting the promise fc.assert returns, so it is awaited.
    await fc.assert(
      fc.property(caseArb, ({ place, startDate, days, criteria }) => {
        const r = findMuhurat({ startDate, days, location: place.location, timeZone: place.timeZone, criteria });
        expect(r.criteria).toEqual(criteria);
        checkAgainstOracle(place, startDate, days, criteria, r);
        runs++;
        if (r.windows.length > 0) nonEmpty++;
      }),
      { numRuns: RUNS },
    );
    // A failure rejects above, so here every run passed and was counted once.
    expect(runs).toBe(RUNS);
    expect(nonEmpty / runs, `${nonEmpty} of ${runs} runs returned a window`).toBeGreaterThanOrEqual(MIN_NON_EMPTY_SHARE);
  }, 60_000);
});
