import { describe, expect, it } from 'vitest';
import { computeDaySummary, computeMonthSummaries } from '../src/panchang/daySummary';
import { computePanchangRange } from '../src/panchang/panchang';

const DELHI = { latitude: 28.6139, longitude: 77.209 };

describe('day summaries for month grids', () => {
  it('agree with the full Panchang (udaya + kshaya tithis, nakshatra at sunrise) over 60 days', () => {
    const full = computePanchangRange({ startDate: '2026-01-01', days: 60, location: DELHI, timeZone: 'Asia/Kolkata' });
    let kshayaSeen = 0;
    for (const p of full) {
      const s = computeDaySummary(p.date, DELHI, 'Asia/Kolkata');
      const rise = Date.parse(p.sun.sunrise!);
      const next = Date.parse(p.sun.nextSunrise!);
      const expected = p.tithi
        .filter((t) => (Date.parse(t.start) <= rise && Date.parse(t.end) > rise) || (Date.parse(t.start) > rise && Date.parse(t.end) < next))
        .map((t) => t.number);
      if (expected.length === 2) kshayaSeen++;
      expect(s.tithis.map((t) => t.number), p.date).toEqual(expected);
      expect(s.nakshatra, p.date).toBe(p.nakshatra[0]!.key);
      expect(s.sunrise).toBe(p.sun.sunrise);
      expect(s.vara).toBe(p.vara.key);
      expect(s.nearBoundary, p.date).toEqual(p.nearBoundary);
    }
    expect(kshayaSeen).toBeGreaterThan(0); // the window must exercise the kshaya branch
  });

  it('covers a whole month', () => {
    const feb = computeMonthSummaries(2026, 2, DELHI, 'Asia/Kolkata');
    expect(feb).toHaveLength(28);
    expect(feb[0]!.date).toBe('2026-02-01');
    expect(feb[27]!.date).toBe('2026-02-28');
  });
});
