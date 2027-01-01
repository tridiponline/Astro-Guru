import { describe, expect, it } from 'vitest';
import { MS_PER_DAY } from '../src/math';
import { hinduDayBounds, POLAR_SPAN_MS } from '../src/panchang/dayBoundaries';
import { computePanchang } from '../src/panchang/panchang';
import { localDateOf, toLocalIso } from '../src/time';
import { POLAR_TRANSITION_DATES, POLAR_TRANSITION_LOCATION_ID, REFERENCE_LOCATIONS } from './fixtures/reference-plan';
import { loadFixture, stats, usnoLocalToMs, type UsnoRiseSetFixture } from './helpers/reference';

/**
 * Day boundaries on Tromsø's polar transition days (audit CALC-2) against
 * every sunrise and sunset the US Naval Observatory lists for those dates
 * (fixture usno-rise-set-polar-transitions.json). USNO rounds to the minute,
 * so the tolerance is the same 45 s as the main rise/set test.
 *
 * The expected boundaries are taken from the USNO events alone with the
 * engine's documented rule: the sunset is the first one within 24 h after the
 * sunrise, the next sunrise the first within 24 h after that sunset, the
 * previous sunset the last within 24 h before the sunrise; a daytime or night
 * of 24 h or more is polar and has no such boundary. An expected "none" is
 * only accepted when USNO data covers the whole 24 h it was looked for in.
 */
const fixture = loadFixture<UsnoRiseSetFixture>('usno-rise-set-polar-transitions.json');
const loc = REFERENCE_LOCATIONS.find((l) => l.id === POLAR_TRANSITION_LOCATION_ID)!;
const TOLERANCE_MS = 45_000;

type Kind = 'Rise' | 'Set';
const events = fixture.records.flatMap((rec) =>
  rec.sun
    .filter((p): p is { phen: Kind; time: string } => (p.phen === 'Rise' || p.phen === 'Set') && p.time !== null)
    .map((p) => ({ kind: p.phen, ms: usnoLocalToMs(rec.date, p.time, rec.tzOffsetHours) })),
);
const covered = new Set(fixture.records.map((r) => r.date));

/** Fails unless the fixture has a record for every civil date that [from, to] touches. */
function assertCovered(from: number, to: number) {
  for (let t = from; ; t += MS_PER_DAY / 2) {
    const d = localDateOf(Math.min(t, to), loc.timeZone);
    expect(covered.has(d), `USNO data for ${d}`).toBe(true);
    if (t >= to) break;
  }
}

function firstAfter(kind: Kind, after: number): number | null {
  const found = events.find((e) => e.kind === kind && e.ms > after && e.ms < after + POLAR_SPAN_MS);
  assertCovered(after, found ? found.ms : after + POLAR_SPAN_MS);
  return found ? found.ms : null;
}

function lastBefore(kind: Kind, before: number): number | null {
  const found = events.filter((e) => e.kind === kind && e.ms < before && e.ms >= before - POLAR_SPAN_MS).at(-1);
  assertCovered(found ? found.ms : before - POLAR_SPAN_MS, before);
  return found ? found.ms : null;
}

type Pair = { label: string; engine: number | null; usno: number | null };

/** Engine boundaries for a date next to those derived from the USNO events. */
function compare(date: string): { pairs: Pair[]; engine: ReturnType<typeof hinduDayBounds> } {
  const engine = hinduDayBounds(date, loc.timeZone, loc);
  const rise = events.find((e) => e.kind === 'Rise' && localDateOf(e.ms, loc.timeZone) === date)!.ms;
  const set = firstAfter('Set', rise);
  const next = set !== null ? firstAfter('Rise', set) : null;
  const previous = lastBefore('Set', rise);
  return {
    engine,
    pairs: [
      { label: `${date} sunrise`, engine: engine.sunrise, usno: rise },
      { label: `${date} sunset after sunrise`, engine: engine.sunset, usno: set },
      { label: `${date} next sunrise`, engine: engine.nextSunrise, usno: next },
      { label: `${date} previous sunset`, engine: engine.previousSunset, usno: previous },
    ],
  };
}

const CASES: Array<[string, string[]]> = [
  // date, warnings the boundaries imply
  ['2026-01-15', ['no-previous-sunset']], // first sunrise after the polar night
  ['2026-05-17', []], // the previous sunset is 76 min before sunrise (a backward search once returned the sunrise itself)
  ['2026-05-18', ['no-sunset-after-sunrise']], // the midnight sun begins
  ['2026-07-26', []], // first sunset after the midnight sun, 30 min before sunrise
  ['2026-07-27', []],
  ['2026-11-27', ['no-next-sunrise']], // last sunrise before the polar night
];

describe('polar transition day boundaries vs USNO (Tromsø)', () => {
  it('the fixture covers the planned dates', () => {
    expect([...covered]).toEqual(POLAR_TRANSITION_DATES);
  });

  it.each(CASES)('%s: sunrise, sunset, next sunrise and previous sunset', (date, warnings) => {
    const { engine, pairs } = compare(date);
    const show = (ms: number | null) => (ms === null ? 'none' : toLocalIso(ms, loc.timeZone));
    for (const { label, engine: mine, usno } of pairs) {
      const msg = `${label}: engine ${show(mine)} vs USNO ${show(usno)}`;
      expect(mine === null, msg).toBe(usno === null);
      if (mine !== null && usno !== null) expect(Math.abs(mine - usno), msg).toBeLessThanOrEqual(TOLERANCE_MS);
    }
    expect(engine.warnings).toEqual(warnings);
    // Never a sunset before the day's sunrise, never a next sunrise before the sunset.
    if (engine.sunset !== null) expect(engine.sunset).toBeGreaterThan(engine.sunrise!);
    if (engine.nextSunrise !== null) expect(engine.nextSunrise).toBeGreaterThan(engine.sunset!);
    if (engine.previousSunset !== null) expect(engine.previousSunset).toBeLessThan(engine.sunrise!);
  });

  it('agreement over every boundary that exists', () => {
    const errors = CASES.flatMap(([date]) => compare(date).pairs)
      .filter((p) => p.engine !== null && p.usno !== null)
      .map((p) => ({ value: (p.engine! - p.usno!) / 1000, label: p.label }));
    const s = stats(errors);
    console.info(`[accuracy] polar transition boundaries: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    // 6 sunrises + 5 sunsets + 4 next sunrises + 5 previous sunsets.
    expect(s.count).toBe(20);
    expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE_MS / 1000);
  });

  it('the Panchang shows the same boundaries and divides only the nights that exist', () => {
    for (const date of ['2026-05-17', '2026-07-26', '2026-07-27']) {
      const b = hinduDayBounds(date, loc.timeZone, loc);
      const p = computePanchang({ date, location: loc, timeZone: loc.timeZone });
      expect(p.sun.sunset).toBe(toLocalIso(b.sunset!, loc.timeZone));
      expect(p.sun.nextSunrise).toBe(toLocalIso(b.nextSunrise!, loc.timeZone));
      // Brahma Muhurta: 14th of 15 parts of the short night that USNO shows before the sunrise.
      const night = b.sunrise! - b.previousSunset!;
      const bm = p.periods.find((x) => x.key === 'brahma-muhurta')!;
      // ISO times are rounded to the second.
      expect(Math.abs(Date.parse(bm.start) - (b.previousSunset! + (13 * night) / 15))).toBeLessThanOrEqual(500);
      expect(Math.abs(Date.parse(bm.end) - (b.previousSunset! + (14 * night) / 15))).toBeLessThanOrEqual(500);
      expect(Date.parse(bm.end) - Date.parse(bm.start)).toBeGreaterThan(60_000);
    }
  });
});
