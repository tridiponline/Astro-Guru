import { describe, expect, it } from 'vitest';
import { nextMoonPhase, nextSunTropicalCrossing, type MoonPhaseTarget } from '../src/lunar';
import { loadFixture, stats, type UsnoPhasesFixture, type UsnoSeasonsFixture } from './helpers/reference';

/**
 * Moon phases are the Amavasya/Purnima (and Ashtami) tithi boundaries:
 * elongation 0°, 90°, 180°, 270°. Equinoxes/solstices check the Sun's
 * tropical longitude. Reference: USNO, rounded to the minute (±30 s).
 */
const PHASE_TARGET: Record<string, MoonPhaseTarget> = {
  'New Moon': 0,
  'First Quarter': 90,
  'Full Moon': 180,
  'Last Quarter': 270,
};

function utc(y: number, m: number, d: number, hhmm: string): number {
  const [h, min] = hhmm.split(':').map(Number);
  return Date.UTC(y, m - 1, d, h!, min!);
}

describe('moon phases and seasons vs USNO', () => {
  it('all 2025–2027 moon phases within 45 s', () => {
    const fixture = loadFixture<UsnoPhasesFixture>('usno-moon-phases.json');
    const errors = fixture.years.flatMap((y) =>
      y.phasedata.map((p) => {
        const ref = utc(p.year, p.month, p.day, p.time);
        const t = nextMoonPhase(PHASE_TARGET[p.phase]!, ref - 86_400_000);
        return { value: (t - ref) / 1000, label: `${p.phase} ${p.year}-${p.month}-${p.day}` };
      }),
    );
    const s = stats(errors);
    console.info(`[accuracy] moon phases: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    expect(s.count).toBeGreaterThan(140);
    expect(s.maxAbs).toBeLessThanOrEqual(45);
  });

  // The Sun moves ~24 s of time per arcsecond; the engine's solar longitude
  // error vs DE441 is ≤ 2″ (≈ 49 s) and USNO rounds to ±30 s, so 90 s is the
  // documented budget (docs/ACCURACY.md).
  it('equinoxes and solstices 2025–2027 within 90 s', () => {
    const fixture = loadFixture<UsnoSeasonsFixture>('usno-seasons.json');
    const errors = fixture.years.flatMap((y) => {
      const events = y.data.filter((e) => e.phenom === 'Equinox' || e.phenom === 'Solstice');
      return events.map((e) => {
        const ref = utc(e.year, e.month, e.day, e.time);
        const target = e.month === 3 ? 0 : e.month === 6 ? 90 : e.month === 9 ? 180 : 270;
        const t = nextSunTropicalCrossing(target, ref - 5 * 86_400_000);
        return { value: (t - ref) / 1000, label: `${e.phenom} ${e.year}-${e.month}` };
      });
    });
    const s = stats(errors);
    console.info(`[accuracy] seasons: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    expect(s.count).toBe(12);
    expect(s.maxAbs).toBeLessThanOrEqual(90);
  });
});
