import { describe, expect, it } from 'vitest';
import { DEFAULT_CRITERIA, findMuhurat } from '@astro-guru/astrology-engine';
import { choghadiyaFilterOf, CHOGHADIYA_FILTERS, DEFAULT_MUHURAT_FORM, muhuratFormToCriteria, MuhuratRequestSchema, searchMuhurat, toggled } from '../src';

const DELHI = { latitude: 28.6139, longitude: 77.209 };

describe('searchMuhurat', () => {
  it('gives the same result as one findMuhurat call, whatever the chunk size', async () => {
    const input = { startDate: '2026-03-01', days: 9, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { excludeWeekdays: ['tuesday' as const] } };
    const whole = findMuhurat(input);
    const progress: number[] = [];
    const chunked = await searchMuhurat(input, { chunkDays: 4, onProgress: (done) => progress.push(done) });
    expect(chunked).toEqual(whole);
    expect(progress).toEqual([4, 8, 9]);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(searchMuhurat({ startDate: '2026-03-01', days: 3, location: DELHI, timeZone: 'Asia/Kolkata' }, { signal: controller.signal })).rejects.toThrow();
  });
});

describe('planner form', () => {
  it('defaults to exactly the engine defaults', () => {
    expect(muhuratFormToCriteria(DEFAULT_MUHURAT_FORM)).toEqual(DEFAULT_CRITERIA);
  });
  it('maps "any time" and the tithi switch', () => {
    const c = muhuratFormToCriteria({ ...DEFAULT_MUHURAT_FORM, timeMode: 'any', skipRikta: false, choghadiya: 'any' });
    expect(c.localTimeWindow).toBeNull();
    expect(c.excludeTithis).toEqual([]);
    expect(c.choghadiyaQualities).toEqual([]);
  });
  it('toggles without duplicates', () => {
    expect(toggled(['a', 'b'], 'a', true)).toEqual(['b', 'a']);
    expect(toggled(['a', 'b'], 'a', false)).toEqual(['b']);
  });
});

describe('Choghadiya filter mapping', () => {
  it('round-trips every offered choice', () => {
    for (const [key, qualities] of Object.entries(CHOGHADIYA_FILTERS)) expect(choghadiyaFilterOf(qualities)).toBe(key);
    expect(choghadiyaFilterOf(['auspicious', 'neutral', 'inauspicious'])).toBe('any');
  });
});

describe('MuhuratRequestSchema', () => {
  const ok = { startDate: '2026-03-01', days: 14, latitude: 28.6, longitude: 77.2, timeZone: 'Asia/Kolkata' };
  it('accepts a minimal request and partial criteria', () => {
    expect(MuhuratRequestSchema.safeParse(ok).success).toBe(true);
    expect(MuhuratRequestSchema.safeParse({ ...ok, criteria: { avoidPeriods: ['rahu-kaal'], localTimeWindow: null } }).success).toBe(true);
  });
  it.each([
    ['too many days', { ...ok, days: 63 }],
    ['ambiguous zone', { ...ok, timeZone: 'IST' }],
    ['bad time', { ...ok, criteria: { localTimeWindow: { start: '25:00', end: '10:00' } } }],
    ['unknown period', { ...ok, criteria: { avoidPeriods: ['bad-luck'] } }],
    ['tithi out of range', { ...ok, criteria: { excludeTithis: [31] } }],
    ['date out of range', { ...ok, startDate: '2101-01-01' }],
  ])('rejects %s', (_name, body) => {
    expect(MuhuratRequestSchema.safeParse(body).success).toBe(false);
  });
});
