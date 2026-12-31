import { describe, expect, it } from 'vitest';
import { riseSetOnLocalDay } from '../src/riseSet';
import { REFERENCE_LOCATIONS } from './fixtures/reference-plan';
import { loadFixture, stats, usnoLocalToMs, type UsnoPhen, type UsnoRiseSetFixture } from './helpers/reference';

/**
 * Sun and Moon rise/set vs the US Naval Observatory (16 locations × 7 dates,
 * including DST zones, UTC+5:45, high latitude and polar day/night).
 * USNO rounds to the minute, so a perfect engine can differ by up to 30 s.
 */
const fixture = loadFixture<UsnoRiseSetFixture>('usno-rise-set.json');
const locById = new Map(REFERENCE_LOCATIONS.map((l) => [l.id, l]));

function first(phens: UsnoPhen[], name: 'Rise' | 'Set'): string | null {
  return phens.find((p) => p.phen === name)?.time ?? null;
}

function compare(body: 'sun' | 'moon') {
  const errors: Array<{ value: number; label: string }> = [];
  const presenceMismatches: string[] = [];
  for (const rec of fixture.records) {
    const loc = locById.get(rec.location)!;
    const engine = riseSetOnLocalDay(body, rec.date, loc.timeZone, loc);
    const phens = body === 'sun' ? rec.sun : rec.moon;
    for (const kind of ['Rise', 'Set'] as const) {
      const usno = first(phens, kind);
      const mine = kind === 'Rise' ? engine.rise : engine.set;
      const label = `${body} ${kind} ${rec.location} ${rec.date}`;
      if (usno === null || mine === null) {
        if ((usno === null) !== (mine === null)) presenceMismatches.push(`${label}: usno=${usno} engine=${mine}`);
        continue;
      }
      const ref = usnoLocalToMs(rec.date, usno, rec.tzOffsetHours);
      errors.push({ value: (mine - ref) / 1000, label });
    }
  }
  return { s: stats(errors), presenceMismatches };
}

describe('rise and set vs USNO', () => {
  it('sunrise/sunset within 45 s at all locations, and polar day/night detected', () => {
    const { s, presenceMismatches } = compare('sun');
    console.info(`[accuracy] sunrise/sunset: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    expect(presenceMismatches).toEqual([]);
    expect(s.count).toBeGreaterThan(200);
    expect(s.maxAbs).toBeLessThanOrEqual(45);
  });

  it('moonrise/moonset within 45 s at all locations', () => {
    const { s, presenceMismatches } = compare('moon');
    console.info(`[accuracy] moonrise/moonset: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    expect(presenceMismatches).toEqual([]);
    expect(s.count).toBeGreaterThan(180);
    expect(s.maxAbs).toBeLessThanOrEqual(45);
  });

  it('reports no sunrise during polar night in Tromsø', () => {
    const loc = locById.get('tromso')!;
    const r = riseSetOnLocalDay('sun', '2025-12-21', loc.timeZone, loc);
    expect(r).toEqual({ rise: null, set: null });
  });
});
