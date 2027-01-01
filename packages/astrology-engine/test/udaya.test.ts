import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { elongation, LUNAR_SEARCH } from '../src/lunar';
import { angleDiff, MS_PER_DAY } from '../src/math';
import { computeDaySummary } from '../src/panchang/daySummary';
import { computePanchang } from '../src/panchang/panchang';
import {
  MAX_ELONGATION_RATE_DEG_PER_DAY,
  sunriseBoundaryFlags,
  tithiBoundaryNear,
  UDAYA_TITHI_BUDGET_SECONDS,
} from '../src/panchang/udaya';
import { findNextCrossing } from '../src/search';
import { NEAR_BOUNDARY_CASES, nearBoundaryCaseCheck, nearBoundaryScan } from './helpers/pinned';
import { riseSetVsUsno, transitionsVsHorizons } from './helpers/verification';

/**
 * Near-boundary flags at sunrise (audit CALC-8): a day is flagged when a
 * tithi boundary lies closer to its sunrise (or, for a possible kshaya tithi,
 * to its next sunrise) than the engine's measured error budget.
 */
const BUDGET_MS = UDAYA_TITHI_BUDGET_SECONDS * 1000;
const ACCURACY_MD = join(fileURLToPath(new URL('.', import.meta.url)), '../../../docs/ACCURACY.md');

describe('error budget', () => {
  it('is the measured maximum sunrise error plus the measured maximum tithi-end error, rounded up, as docs/ACCURACY.md states them', () => {
    const sunrise = riseSetVsUsno('sun').stats;
    const tithiEnds = transitionsVsHorizons().tithi;
    expect(UDAYA_TITHI_BUDGET_SECONDS).toBe(Math.ceil(sunrise.maxAbs + tithiEnds.maxAbs));
    // The rows of the "Measured agreement" table the budget is derived from.
    const doc = readFileSync(ACCURACY_MD, 'utf8');
    expect(doc).toContain(`| Sunrise / sunset vs USNO | ${sunrise.count} | ${sunrise.maxAbs.toFixed(1)} s |`);
    expect(doc).toContain(`| Tithi ends vs DE441 | ${tithiEnds.count} | ${tithiEnds.maxAbs.toFixed(1)} s |`);
    // The method block quotes the same numbers.
    const method = computePanchang({ date: '2026-06-30', location: { latitude: 28.6139, longitude: 77.209 }, timeZone: 'Asia/Kolkata' }).method.nearBoundary;
    expect(method).toContain(`within ${UDAYA_TITHI_BUDGET_SECONDS} s of the sunrise`);
    expect(method).toContain(`USNO (${sunrise.maxAbs.toFixed(1)} s)`);
    expect(method).toContain(`JPL DE441 (${tithiEnds.maxAbs.toFixed(1)} s)`);
  });

  it('the elongation rate bound used to skip the search holds (random instants 1900–2100)', async () => {
    let max = 0;
    let min = Infinity;
    // fast-check 5: assert returns a promise, which must be awaited for a failure to fail this test.
    await fc.assert(
      fc.property(fc.integer({ min: Date.UTC(1900, 0, 1), max: Date.UTC(2100, 0, 1) }), (ms) => {
        const rate = (angleDiff(elongation(ms + 30 * 60_000), elongation(ms - 30 * 60_000)) / 3_600_000) * MS_PER_DAY;
        max = Math.max(max, rate);
        min = Math.min(min, rate);
        expect(rate).toBeLessThan(MAX_ELONGATION_RATE_DEG_PER_DAY);
        expect(rate).toBeGreaterThan(10);
      }),
      { numRuns: 3000 },
    );
    expect(max).toBeGreaterThan(14); // the sample reaches the fast end (perigee)
    expect(min).toBeLessThan(11);
  });
});

describe('tithiBoundaryNear', () => {
  // Any instant can stand in for a sunrise: take a real tithi boundary B
  // (found by a separate search) and an offset d, and look from B + d.
  it('finds a boundary exactly when it is less than the budget away (property)', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(1900, 0, 1), max: Date.UTC(2100, 0, 1) }),
        fc.integer({ min: 0, max: 29 }),
        fc.integer({ min: -2 * BUDGET_MS, max: 2 * BUDGET_MS }),
        (from, k, offsetMs) => {
          const boundary = findNextCrossing(elongation, k * 12, from, { ...LUNAR_SEARCH, toleranceMs: 1 })!;
          // Within 5 ms of the budget the two searches (each to 1 ms) cannot decide.
          fc.pre(Math.abs(Math.abs(offsetMs) - BUDGET_MS) > 5);
          const sunrise = boundary - offsetMs;
          const found = tithiBoundaryNear(sunrise);
          expect(found !== null).toBe(Math.abs(offsetMs) < BUDGET_MS);
          if (!found) return;
          expect(Math.abs(found.boundaryMs - boundary)).toBeLessThan(2);
          expect(found.endingTithi).toBe(k === 0 ? 30 : k);
          expect(found.beginningTithi).toBe(k + 1);
          const [flag] = sunriseBoundaryFlags(sunrise, null);
          expect(flag).toMatchObject({ key: 'udaya-tithi-near-boundary', budgetSeconds: UDAYA_TITHI_BUDGET_SECONDS });
          // The side is undecidable within the two searches' 1 ms.
          if (Math.abs(offsetMs) > 2) expect(flag!.side).toBe(offsetMs > 0 ? 'after-sunrise' : 'before-sunrise');
          expect(flag!.marginSeconds).toBeLessThanOrEqual(Math.abs(offsetMs) / 1000 + 0.002);
          expect(flag!.marginSeconds).toBeGreaterThan(Math.abs(offsetMs) / 1000 - 0.102);
          expect(flag!.marginSeconds).toBeLessThan(UDAYA_TITHI_BUDGET_SECONDS);
        },
      ),
      { numRuns: 400 },
    );
  });

  it('flags a possible kshaya tithi at the next sunrise only when the tithi ending there is not the udaya tithi', () => {
    // Shukla Chaturdashi (14) → Purnima (15) at B. A day whose sunrise has 13 in force: 14 began after it.
    const b = findNextCrossing(elongation, 14 * 12, Date.UTC(2026, 0, 1), { ...LUNAR_SEARCH, toleranceMs: 1 })!;
    const next = b - 10_050; // the boundary is 10.05 s after the next sunrise
    const kshayaDay = findNextCrossing(elongation, 13 * 12, b - 3 * MS_PER_DAY, { ...LUNAR_SEARCH, toleranceMs: 1 })! - 3_600_000;
    expect(Math.floor(elongation(kshayaDay) / 12) + 1).toBe(13);
    expect(sunriseBoundaryFlags(kshayaDay, next)).toEqual([
      { key: 'kshaya-tithi-near-boundary', side: 'after-sunrise', marginSeconds: 10, budgetSeconds: UDAYA_TITHI_BUDGET_SECONDS, endingTithi: 14, beginningTithi: 15 },
    ]);
    // A day with 14 already in force at sunrise (vriddhi if 14 still holds at the next one): not flagged.
    const vriddhiDay = b - 10 * 3_600_000; // tithis last at least about 19 hours
    expect(Math.floor(elongation(vriddhiDay) / 12) + 1).toBe(14);
    expect(sunriseBoundaryFlags(vriddhiDay, next)).toEqual([]);
    expect(sunriseBoundaryFlags(null, next)).toEqual([]);
  });
});

describe('Panchang and day summary flags', () => {
  for (const c of NEAR_BOUNDARY_CASES) {
    it(`${c.label}: ${c.flags.length ? c.flags.map((f) => `${f.key} ${f.marginSeconds} s ${f.side}`).join(', ') : 'no flag'}`, () => {
      const r = nearBoundaryCaseCheck(c);
      expect(r.mismatches).toEqual([]);
      // The flagged boundary is the one the Panchang lists (its ISO times are to the second, its search to 0.5 s).
      const p = r.panchang;
      for (const f of p.nearBoundary) {
        const sunrise = Date.parse(f.key === 'udaya-tithi-near-boundary' ? p.sun.sunrise! : p.sun.nextSunrise!);
        const boundary = sunrise + (f.side === 'after-sunrise' ? 1 : -1) * f.marginSeconds * 1000;
        // The list starts at the sunrise and ends at the next one, so it may hold only one of the two tithis.
        const listed = p.tithi.find((t) => t.number === f.endingTithi)?.end ?? p.tithi.find((t) => t.number === f.beginningTithi)!.start;
        expect(Math.abs(Date.parse(listed) - boundary)).toBeLessThan(1_600);
      }
    });
  }

  it('the flags are exactly those an independent search gives, over every date of 2024–2025 at four places', () => {
    const scan = nearBoundaryScan();
    expect(scan.mismatches).toEqual([]);
    expect(scan.checked).toBe(4 * 731);
    // Both kinds occur; most days have neither.
    expect(scan.udaya).toBeGreaterThanOrEqual(5);
    expect(scan.kshaya).toBeGreaterThanOrEqual(3);
    expect(scan.flagged).toBeLessThan(scan.checked / 100);
  });

  it('use the chosen sunrise convention', () => {
    // Centre of the disc without refraction: the 2026-06-30 sunrise moves about 4 minutes later, past the boundary.
    const loc = { latitude: 28.6139, longitude: 77.209 };
    const s = computeDaySummary('2026-06-30', loc, 'Asia/Kolkata', 'center-unrefracted');
    expect(s.tithis.map((t) => t.number)).toEqual([16]);
    expect(s.nearBoundary).toEqual([]);
  });
});
