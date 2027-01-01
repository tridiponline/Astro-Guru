import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildRows, REGISTER_PATH, renderRegister } from '../scripts/verification-register';
import { provenance } from './helpers/verification';

/**
 * docs/CALCULATION_VERIFICATION.md must be the current engine output, and no
 * row may claim independent validation without a stored reference behind it.
 */
describe('calculation verification register', () => {
  const rows = buildRows();

  it('every compared row is within its tolerance', () => {
    expect(rows.filter((r) => !r.pass).map((r) => `${r.calculation}: ${r.actual}`)).toEqual([]);
  });

  // 'Independently validated' means compared with a USNO or JPL Horizons
  // fixture. Published values that are not such a fixture (Meeus, the IAE
  // ayanamsa values, Spica) are 'Pinned'.
  it('every independently validated row names a committed USNO or JPL Horizons fixture and its retrieval date', () => {
    const validated = rows.filter((x) => x.status === 'Independently validated');
    expect(validated.length).toBeGreaterThan(0);
    for (const r of validated) {
      const m = /`((?:usno|horizons)-[a-z-]+\.json)`, retrieved (\d{4}-\d{2}-\d{2})/.exec(r.reference);
      expect(m, `${r.calculation}: ${r.reference}`).not.toBeNull();
      const p = provenance(m![1]!);
      expect(p.retrievedAt.slice(0, 10), r.calculation).toBe(m![2]);
      expect(p.source, r.calculation).toMatch(/US Naval Observatory|JPL Horizons/);
    }
  });

  // The polar ascendant row cites the Swiss Ephemeris documentation for its convention only.
  it('rows checked against Meeus, the IAE or the Swiss Ephemeris documentation are not marked independently validated', () => {
    const secondary = rows.filter((r) => /Meeus|published-ayanamsa\.json|Swiss Ephemeris/.test(r.reference));
    expect(secondary.map((r) => r.calculation)).toEqual([
      'Mean ascending node of the Moon (mean Rahu)',
      'Lahiri ayanamsa anchor',
      'Lahiri mean ayanamsa vs printed IAE values',
      'Sidereal longitude of Spica (Chitra) under Lahiri',
      'Ascendant inside the polar circles: the rising point, never the setting one',
    ]);
    for (const r of secondary) expect(r.status, r.calculation).toBe('Pinned');
  });

  it('rows without a comparison are marked Not verified', () => {
    for (const r of rows.filter((x) => x.actual.startsWith('— (not compared)'))) {
      expect(r.status, r.calculation).toBe('Not verified');
    }
  });

  it('docs/CALCULATION_VERIFICATION.md is up to date (regenerate with: npm run verification:register -w @astro-guru/astrology-engine -- --write)', () => {
    expect(readFileSync(REGISTER_PATH, 'utf8')).toBe(renderRegister(rows));
  });
});
