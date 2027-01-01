import { describe, expect, it } from 'vitest';
import { hinduDayBounds, type HinduDayBounds } from '../src/panchang/dayBoundaries';
import { computePanchang } from '../src/panchang/panchang';
import { addDays, endOfLocalDay, localDateOf, toLocalIso } from '../src/time';
import { POLAR_EDGE_DATES, POLAR_EDGE_LOCATIONS, POLAR_TRANSITION_DATES } from './fixtures/reference-plan';
import { loadFixture, type UsnoRiseSetFixture } from './helpers/reference';
import {
  boundaryMismatches,
  polarEdgesVsUsno,
  polarEdgeUsno,
  POLAR_EDGE_BOUNDARIES,
  POLAR_EDGE_CASES,
  polarTransitionPlace,
  POLAR_TRANSITION_BOUNDARIES,
  POLAR_TRANSITION_CASES,
  polarTransitionsVsUsno,
  TOLERANCE,
  usnoSunEvents,
} from './helpers/verification';

/**
 * Day boundaries on Tromsø's polar transition days (audit CALC-2) against
 * every sunrise and sunset the US Naval Observatory lists for those dates
 * (fixture usno-rise-set-polar-transitions.json). USNO rounds to the minute,
 * so the tolerance is the same 45 s as the main rise/set test.
 *
 * The expected boundaries are taken from the USNO events alone with the
 * engine's documented rule (usnoSunEvents in helpers/verification.ts, shared
 * with the calculation verification register): the sunset is the first one
 * within 24 h after the sunrise, the next sunrise the first within 24 h after
 * that sunset, the previous sunset the last within 24 h before the sunrise; a
 * daytime or night of 24 h or more is polar and has no such boundary. An
 * expected "none" is only accepted when USNO data covers the whole 24 h it
 * was looked for in.
 */
const fixture = loadFixture<UsnoRiseSetFixture>('usno-rise-set-polar-transitions.json');
const loc = polarTransitionPlace();
const TOLERANCE_MS = TOLERANCE.riseSetSeconds * 1000;

const tromso = usnoSunEvents(fixture.records, loc);

/** Never a sunset before the day's sunrise, never a next sunrise before the sunset. */
function expectOrdered(engine: HinduDayBounds) {
  if (engine.sunset !== null) expect(engine.sunset).toBeGreaterThan(engine.sunrise!);
  if (engine.nextSunrise !== null) expect(engine.nextSunrise).toBeGreaterThan(engine.sunset!);
  if (engine.previousSunset !== null) expect(engine.previousSunset).toBeLessThan(engine.sunrise!);
}

describe('polar transition day boundaries vs USNO (Tromsø)', () => {
  it('the fixture covers the planned dates', () => {
    expect([...tromso.covered]).toEqual(POLAR_TRANSITION_DATES);
  });

  it.each(POLAR_TRANSITION_CASES)('%s: sunrise, sunset, next sunrise and previous sunset', (date, warnings) => {
    const { engine, pairs } = tromso.compare(date);
    // Each boundary USNO implies exists in the engine within the tolerance, and each one it implies missing is missing.
    expect(boundaryMismatches(pairs)).toEqual([]);
    expect(engine.warnings).toEqual(warnings);
    expectOrdered(engine);
  });

  it('agreement over every boundary that exists', () => {
    const c = polarTransitionsVsUsno();
    const s = c.stats;
    console.info(`[accuracy] polar transition boundaries: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    // 6 sunrises + 5 sunsets + 4 next sunrises + 5 previous sunsets.
    expect(s.count).toBe(POLAR_TRANSITION_BOUNDARIES);
    expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE.riseSetSeconds);
    expect(c.mismatches).toEqual([]);
    expect(c.warningMismatches).toEqual([]);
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
  const place = (id: string) => POLAR_EDGE_LOCATIONS.find((l) => l.id === id)!;
  const usno = polarEdgeUsno;

  it('the fixture covers the planned dates', () => {
    for (const l of POLAR_EDGE_LOCATIONS) expect([...usno(l.id).covered]).toEqual(POLAR_EDGE_DATES[l.id]);
  });

  it('the first sunrise on each date, or none, as USNO lists it', () => {
    const first = polarEdgesVsUsno().firstSunrise;
    expect(first.pairs.map((p) => p.label)).toEqual(
      POLAR_EDGE_LOCATIONS.flatMap((l) => POLAR_EDGE_DATES[l.id]!.map((date) => `${l.id} ${date} first sunrise`)),
    );
    expect(first.mismatches).toEqual([]);
  });

  it.each(POLAR_EDGE_CASES)('%s %s: sunrise, sunset, next sunrise and previous sunset', (id, date, warnings) => {
    const { engine, pairs } = usno(id).compare(date);
    expect(boundaryMismatches(pairs)).toEqual([]);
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
    const c = polarEdgesVsUsno();
    const s = c.stats;
    console.info(`[accuracy] polar edge boundaries: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    // Utqiagvik: sunrise, sunset, next sunrise (no previous sunset); Vardø: all four.
    expect(s.count).toBe(POLAR_EDGE_BOUNDARIES);
    expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE.riseSetSeconds);
    expect(c.mismatches).toEqual([]);
    expect(c.warningMismatches).toEqual([]);
  });
});
