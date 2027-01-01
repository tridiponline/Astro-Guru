/**
 * Vitest setup for packages with property tests (audit TEST-12).
 *
 * Property tests explore different cases on every run. A failure prints its
 * seed; to replay the whole run with that seed, without editing a test:
 *
 *   FC_SEED=<seed> npx vitest run test/<file>.test.ts
 */
import * as fc from 'fast-check';

const raw = process.env.FC_SEED;
if (raw !== undefined && raw !== '') {
  const seed = Number(raw);
  if (!Number.isInteger(seed)) throw new Error(`FC_SEED must be an integer, got "${raw}"`);
  fc.configureGlobal({ ...fc.readConfigureGlobal(), seed });
}
