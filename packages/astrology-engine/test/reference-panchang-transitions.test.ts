import { describe, expect, it } from 'vitest';
import { computePanchang } from '../src/panchang/panchang';
import { trueAyanamsa } from '../src/ayanamsa';
import { angleDiff, norm360 } from '../src/math';
import { interpolateAngle, jdToMs, loadFixture, stats, type HorizonsHourlyFixture } from './helpers/reference';

/**
 * Independent check of Panchang limb boundaries: at every transition instant
 * the engine reports, JPL DE441 Sun/Moon longitudes (interpolated from hourly
 * Horizons samples) must put the relevant angle on the boundary. The angle
 * error is converted to a time error using the JPL rate of change.
 *
 * Nakshatra and yoga apply the engine's Lahiri ayanamsa to the JPL longitudes
 * (the ayanamsa is a definition, not an observable); tithi and karana are
 * ayanamsa-free.
 */
const fixture = loadFixture<HorizonsHourlyFixture>('horizons-hourly.json');
const windows = [...new Set(fixture.windows.map((w) => w.window))];

const DELHI = { latitude: 28.6139, longitude: 77.209 };

function datesIn(startMs: number, endMs: number): string[] {
  const out: string[] = [];
  for (let t = startMs + 86_400_000; t < endMs - 2 * 86_400_000; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

describe('Panchang transitions vs JPL Horizons DE441', () => {
  const errors: Record<string, Array<{ value: number; label: string }>> = { tithi: [], karana: [], nakshatra: [], yoga: [] };

  for (const id of windows) {
    const sun = fixture.windows.find((w) => w.window === id && w.body === 'sun')!.rows;
    const moon = fixture.windows.find((w) => w.window === id && w.body === 'moon')!.rows;
    const first = jdToMs(sun[0]![0]);
    const last = jdToMs(sun[sun.length - 1]![0]);
    const jplSun = (ms: number) => interpolateAngle(sun, ms);
    const jplMoon = (ms: number) => interpolateAngle(moon, ms);
    const angle = {
      tithi: (ms: number) => norm360(jplMoon(ms) - jplSun(ms)),
      karana: (ms: number) => norm360(jplMoon(ms) - jplSun(ms)),
      nakshatra: (ms: number) => norm360(jplMoon(ms) - trueAyanamsa(ms)),
      yoga: (ms: number) => norm360(jplMoon(ms) + jplSun(ms) - 2 * trueAyanamsa(ms)),
    };
    const division = { tithi: 12, karana: 6, nakshatra: 360 / 27, yoga: 360 / 27 };

    for (const date of datesIn(first, last)) {
      const p = computePanchang({ date, location: DELHI, timeZone: 'Asia/Kolkata' });
      const lists = { tithi: p.tithi, karana: p.karana, nakshatra: p.nakshatra, yoga: p.yoga };
      for (const limb of ['tithi', 'karana', 'nakshatra', 'yoga'] as const) {
        for (const span of lists[limb]) {
          const t = Date.parse(span.end);
          if (t < first + 7_200_000 || t > last - 7_200_000) continue;
          const boundary = norm360(span.number * division[limb]);
          const fn = angle[limb];
          const rate = angleDiff(fn(t + 1_800_000), fn(t - 1_800_000)) / 3_600_000; // deg per ms
          const errSeconds = -angleDiff(fn(t), boundary) / rate / 1000;
          errors[limb]!.push({ value: errSeconds, label: `${limb} ${span.key} end ${span.end}` });
        }
      }
    }
  }

  for (const limb of ['tithi', 'karana', 'nakshatra', 'yoga'] as const) {
    it(`${limb} boundaries agree with DE441 within 20 s`, () => {
      const s = stats(errors[limb]!);
      console.info(`[accuracy] ${limb} boundaries: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
      expect(s.count).toBeGreaterThan(5);
      expect(s.maxAbs).toBeLessThanOrEqual(20);
    });
  }
});
