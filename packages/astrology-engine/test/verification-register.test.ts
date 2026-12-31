import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildRows, REGISTER_PATH, renderRegister } from '../scripts/verification-register';

/**
 * docs/CALCULATION_VERIFICATION.md must be the current engine output, and no
 * row may claim independent validation without a stored reference behind it.
 */
describe('calculation verification register', () => {
  const rows = buildRows();

  it('every compared row is within its tolerance', () => {
    expect(rows.filter((r) => !r.pass).map((r) => `${r.calculation}: ${r.actual}`)).toEqual([]);
  });

  it('every independently validated row names a committed fixture or a published value stored in a test', () => {
    for (const r of rows.filter((x) => x.status === 'Independently validated')) {
      expect(r.reference, r.calculation).toMatch(/`[a-z-]+\.json`|value stored in `test\/[a-z-]+\.test\.ts`/);
      expect(r.reference, r.calculation).toMatch(/retrieved \d{4}-\d{2}-\d{2}|Meeus/);
    }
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
