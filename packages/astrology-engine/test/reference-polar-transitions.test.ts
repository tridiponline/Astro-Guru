import { describe, expect, it } from 'vitest';
import { MS_PER_DAY } from '../src/math';
import { hinduDayBounds, POLAR_SPAN_MS } from '../src/panchang/dayBoundaries';
import { computePanchang } from '../src/panchang/panchang';
import { addDays, endOfLocalDay, localDateOf, toLocalIso } from '../src/time';
import {
  POLAR_EDGE_DATES,
  POLAR_EDGE_LOCATIONS,
  POLAR_TRANSITION_DATES,
  POLAR_TRANSITION_LOCATION_ID,
  REFERENCE_LOCATIONS,
  type ReferenceLocation,
} from './fixtures/reference-plan';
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
type Bounds = ReturnType<typeof hinduDayBounds>;
type Pair = { label: string; engine: number | null; usno: number | null };

/** The Sun's rises and sets that USNO lists for one place, with the rule-based lookups used below. */
function usnoSun(records: UsnoRiseSetFixture['records'], place: ReferenceLocation) {
  const events = records.flatMap((rec) =>
    rec.sun
      .filter((p): p is { phen: Kind; time: string } => (p.phen === 'Rise' || p.phen === 'Set') && p.time !== null)
      .map((p) => ({ kind: p.phen, ms: usnoLocalToMs(rec.date, p.time, rec.tzOffsetHours) })),
  );
  const covered = new Set(records.map((r) => r.date));

  /** Fails unless the fixture has a record for every civil date that [from, to] touches. */
  function assertCovered(from: number, to: number) {
    for (let t = from; ; t += MS_PER_DAY / 2) {
      const d = localDateOf(Math.min(t, to), place.timeZone);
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

  /** The first sunrise USNO lists on a civil date, or null (the fixture must cover the date). */
  function riseOn(date: string): number | null {
    expect(covered.has(date), `USNO data for ${date}`).toBe(true);
    return events.find((e) => e.kind === 'Rise' && localDateOf(e.ms, place.timeZone) === date)?.ms ?? null;
  }

  /** Engine boundaries for a date next to those derived from the USNO events. */
  function compare(date: string): { pairs: Pair[]; engine: Bounds } {
    const engine = hinduDayBounds(date, place.timeZone, place);
    const rise = riseOn(date)!;
    const set = firstAfter('Set', rise);
    const next = set !== null ? firstAfter('Rise', set) : null;
    const previous = lastBefore('Set', rise);
    return {
      engine,
      pairs: [
        { label: `${place.id} ${date} sunrise`, engine: engine.sunrise, usno: rise },
        { label: `${place.id} ${date} sunset after sunrise`, engine: engine.sunset, usno: set },
        { label: `${place.id} ${date} next sunrise`, engine: engine.nextSunrise, usno: next },
        { label: `${place.id} ${date} previous sunset`, engine: engine.previousSunset, usno: previous },
      ],
    };
  }

  return { covered, riseOn, compare };
}

const tromso = usnoSun(fixture.records, loc);

/** Each boundary USNO implies exists in the engine within the tolerance, and each one it implies missing is missing. */
function expectPairsAgree(pairs: Pair[], timeZone: string) {
  const show = (ms: number | null) => (ms === null ? 'none' : toLocalIso(ms, timeZone));
  for (const { label, engine: mine, usno } of pairs) {
    const msg = `${label}: engine ${show(mine)} vs USNO ${show(usno)}`;
    expect(mine === null, msg).toBe(usno === null);
    if (mine !== null && usno !== null) expect(Math.abs(mine - usno), msg).toBeLessThanOrEqual(TOLERANCE_MS);
  }
}

/** Never a sunset before the day's sunrise, never a next sunrise before the sunset. */
function expectOrdered(engine: Bounds) {
  if (engine.sunset !== null) expect(engine.sunset).toBeGreaterThan(engine.sunrise!);
  if (engine.nextSunrise !== null) expect(engine.nextSunrise).toBeGreaterThan(engine.sunset!);
  if (engine.previousSunset !== null) expect(engine.previousSunset).toBeLessThan(engine.sunrise!);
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
    expect([...tromso.covered]).toEqual(POLAR_TRANSITION_DATES);
  });

  it.each(CASES)('%s: sunrise, sunset, next sunrise and previous sunset', (date, warnings) => {
    const { engine, pairs } = tromso.compare(date);
    expectPairsAgree(pairs, loc.timeZone);
    expect(engine.warnings).toEqual(warnings);
    expectOrdered(engine);
  });

  it('agreement over every boundary that exists', () => {
    const errors = CASES.flatMap(([date]) => tromso.compare(date).pairs)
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

/**
 * Two more polar places (fixture usno-rise-set-polar-edges.json), for the
 * cases found when reviewing the CALC-2 and CALC-3 fixes: at Utqiagvik the
 * date before the first sunrise after the polar night has no sunrise, and at
 * Vardø on 2026-05-14 the night (USNO: set 23:47, rise 23:56) ends on the same
 * civil date, with no sunrise on 05-15 or 05-16.
 */
describe('polar edge days vs USNO (Utqiagvik, Vardø)', () => {
  const edges = loadFixture<UsnoRiseSetFixture>('usno-rise-set-polar-edges.json');
  const place = (id: string) => POLAR_EDGE_LOCATIONS.find((l) => l.id === id)!;
  const usno = (id: string) => usnoSun(edges.records.filter((r) => r.location === id), place(id));

  it('the fixture covers the planned dates', () => {
    for (const l of POLAR_EDGE_LOCATIONS) expect([...usno(l.id).covered]).toEqual(POLAR_EDGE_DATES[l.id]);
  });

  it('the first sunrise on each date, or none, as USNO lists it', () => {
    for (const l of POLAR_EDGE_LOCATIONS) {
      const u = usno(l.id);
      for (const date of POLAR_EDGE_DATES[l.id]!) {
        const mine = hinduDayBounds(date, l.timeZone, l).sunrise;
        const theirs = u.riseOn(date);
        expect(mine === null, `${l.id} ${date}`).toBe(theirs === null);
        if (mine !== null) expect(Math.abs(mine - theirs!), `${l.id} ${date}`).toBeLessThanOrEqual(TOLERANCE_MS);
      }
    }
  });

  it.each([
    ['utqiagvik', '2026-01-22', ['no-previous-sunset']], // first sunrise after the polar night
    ['vardo', '2026-05-14', []], // sunset 23:47 and next sunrise 23:56 on the same date
  ] as const)('%s %s: sunrise, sunset, next sunrise and previous sunset', (id, date, warnings) => {
    const { engine, pairs } = usno(id).compare(date);
    expectPairsAgree(pairs, place(id).timeZone);
    expect(engine.warnings).toEqual(warnings);
    expectOrdered(engine);
  });

  it('a date without a sunrise is listed up to the next date’s first sunrise, so no hours are left out', () => {
    // Utqiagvik 2026-01-21: no sunrise; the Panchang runs from midnight to the
    // sunrise of 01-22 (USNO 13:24), where the next date's Panchang starts.
    const u = place('utqiagvik');
    const jan21 = hinduDayBounds('2026-01-21', u.timeZone, u);
    const jan22 = hinduDayBounds('2026-01-22', u.timeZone, u);
    expect(jan21.warnings).toEqual(['no-sunrise', 'no-sunset']);
    expect(Math.abs(jan21.end - usno('utqiagvik').riseOn('2026-01-22')!)).toBeLessThanOrEqual(TOLERANCE_MS);
    expect(jan21.end).toBe(jan22.start);
    expect(jan22.start).toBe(jan22.sunrise);
    // Vardø: the span of 05-14 runs past its second sunrise (23:56) to midnight,
    // where 05-15 starts, and 05-15 to midnight, USNO listing no sunrise on 05-16.
    const v = place('vardo');
    const may14 = hinduDayBounds('2026-05-14', v.timeZone, v);
    expect(localDateOf(may14.nextSunrise!, v.timeZone)).toBe('2026-05-14');
    expect(may14.end).toBe(endOfLocalDay('2026-05-14', v.timeZone));
    expect(may14.end).toBe(hinduDayBounds('2026-05-15', v.timeZone, v).start);
    expect(hinduDayBounds('2026-05-15', v.timeZone, v).end).toBe(endOfLocalDay('2026-05-15', v.timeZone));
    expect(usno('vardo').riseOn(addDays('2026-05-15', 1))).toBeNull();
  });

  it('agreement over every boundary that exists', () => {
    const errors = [usno('utqiagvik').compare('2026-01-22'), usno('vardo').compare('2026-05-14')]
      .flatMap((c) => c.pairs)
      .filter((p) => p.engine !== null && p.usno !== null)
      .map((p) => ({ value: (p.engine! - p.usno!) / 1000, label: p.label }));
    const s = stats(errors);
    console.info(`[accuracy] polar edge boundaries: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    // Utqiagvik: sunrise, sunset, next sunrise (no previous sunset); Vardø: all four.
    expect(s.count).toBe(7);
    expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE_MS / 1000);
  });
});
