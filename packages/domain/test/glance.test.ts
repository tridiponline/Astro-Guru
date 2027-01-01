import { describe, expect, it } from 'vitest';
import { computePanchang } from '@astro-guru/astrology-engine';
import { glance, pakshaDayNumber } from '../src';

const VARANASI = { latitude: 25.3167, longitude: 83.0104 };
const day = (date: string) => computePanchang({ date, location: VARANASI, timeZone: 'Asia/Kolkata' });
const ist = (local: string) => Date.parse(`${local}+05:30`);
const summary = (g: ReturnType<typeof glance>) => g.now.map((x) => `${x.kind}:${x.key}`);

describe('glance (Varanasi, 15 January 2026)', () => {
  const p = day('2026-01-15');

  it('lists only Rahu Kaal and Abhijit Muhurta as key times, in engine order, on any date', () => {
    const g = glance(p, null);
    expect(g.now).toEqual([]);
    expect(g.next).toBeNull();
    expect(g.keyTimes.map((x) => x.key)).toEqual(['abhijit-muhurta', 'rahu-kaal']);
    expect(g.keyTimes[0]).toBe(p.periods.find((x) => x.key === 'abhijit-muhurta'));
  });

  it('07:00: Yamaganda, Shubh and the first hora; next change at 8:05 am', () => {
    const g = glance(p, ist('2026-01-15T07:00:00'));
    expect(summary(g)).toEqual(['period:yamaganda', 'choghadiya:shubh', 'hora:jupiter']);
    expect(g.now[0]).toMatchObject({ quality: 'inauspicious', start: '2026-01-15T06:45:21+05:30', end: '2026-01-15T08:05:51+05:30' });
    expect(g.now[2]!.quality).toBeUndefined();
    expect(g.next).toEqual({
      at: '2026-01-15T08:05:51+05:30',
      events: [
        { kind: 'period', edge: 'ends', key: 'yamaganda', quality: 'inauspicious' },
        { kind: 'choghadiya', edge: 'begins', key: 'rog', quality: 'inauspicious' },
      ],
    });
  });

  it('12:30: Labh and the Saturn hora; Rahu Kaal and Amrit begin together at 1:27 pm', () => {
    const g = glance(p, ist('2026-01-15T12:30:00'));
    expect(summary(g)).toEqual(['choghadiya:labh', 'hora:saturn']);
    expect(g.next!.at).toBe('2026-01-15T13:27:52+05:30');
    expect(g.next!.events).toEqual([
      { kind: 'period', edge: 'begins', key: 'rahu-kaal', quality: 'inauspicious' },
      { kind: 'choghadiya', edge: 'begins', key: 'amrit', quality: 'auspicious' },
    ]);
  });

  it('23:00: the night Kaal choghadiya; Nishita Muhurta begins next (hora changes are not reported)', () => {
    const g = glance(p, ist('2026-01-15T23:00:00'));
    expect(summary(g)).toEqual(['choghadiya:kaal', 'hora:sun']);
    expect(g.next).toEqual({ at: '2026-01-15T23:40:48+05:30', events: [{ kind: 'period', edge: 'begins', key: 'nishita-muhurta', quality: 'neutral' }] });
  });

  it('reports the tithi that begins and the sunset', () => {
    expect(glance(p, ist('2026-01-15T17:00:00')).next).toEqual({ at: '2026-01-15T17:29:22+05:30', events: [{ kind: 'choghadiya', edge: 'begins', key: 'amrit', quality: 'auspicious' }, { kind: 'sunset' }] });
    expect(glance(p, ist('2026-01-15T20:00:00')).next).toEqual({
      at: '2026-01-15T20:16:56+05:30',
      events: [{ kind: 'tithi', edge: 'begins', key: 'trayodashi', paksha: 'krishna' }],
    });
  });

  it('keeps the Wednesday note on Abhijit Muhurta', () => {
    const wed = day('2026-01-14');
    const g = glance(wed, ist('2026-01-14T12:00:00'));
    expect(g.now.find((x) => x.key === 'abhijit-muhurta')).toMatchObject({ note: 'not-observed-on-wednesday' });
  });
});

describe('glance before sunrise', () => {
  it('02:00 on 16 January: the night choghadiya and hora come from the 15th', () => {
    const p = day('2026-01-16');
    const prev = day('2026-01-15');
    const now = ist('2026-01-16T02:00:00');
    const g = glance(p, now, prev);
    expect(summary(g)).toEqual(['choghadiya:udveg', 'hora:moon']);
    expect(g.now[0]).toMatchObject({ start: '2026-01-16T01:46:50+05:30', end: '2026-01-16T03:26:19+05:30' });
    expect(g.next).toEqual({ at: '2026-01-16T03:26:19+05:30', events: [{ kind: 'choghadiya', edge: 'begins', key: 'shubh', quality: 'auspicious' }] });
    // Key times are always the date's own.
    expect(g.keyTimes.every((x) => x.start.startsWith('2026-01-16'))).toBe(true);
    // Without the previous day nothing is in force yet.
    expect(glance(p, now).now).toEqual([]);
  });

  it('after midnight, periods of the previous day still in force are listed once', () => {
    const p = day('2026-01-16');
    const prev = day('2026-01-15');
    const now = ist('2026-01-16T00:10:00');
    const g = glance(p, now, prev);
    expect(g.now.filter((x) => x.kind === 'period').map((x) => x.key)).toEqual(['nishita-muhurta']);
    const doubled = glance(p, now, { ...prev, periods: [...prev.periods, ...prev.periods] });
    expect(doubled.now).toEqual(g.now);
  });

  it('just before sunrise the next change is the sunrise itself, with the first choghadiya', () => {
    const p = day('2026-01-16');
    const g = glance(p, ist('2026-01-16T06:30:00'), day('2026-01-15'));
    expect(g.next!.at).toBe(p.sun.sunrise);
    expect(g.next!.events.map((e) => e.kind)).toEqual(['choghadiya', 'sunrise']);
  });
});

describe('glance on a polar day', () => {
  // Tromsø, 5 January 2026: polar night, so the engine lists limbs for the civil day only.
  const p = computePanchang({ date: '2026-01-05', location: { latitude: 69.6492, longitude: 18.9553 }, timeZone: 'Europe/Oslo' });

  it('has no key times or current periods, and reports limb changes only', () => {
    expect(p.warnings).toContain('no-sunrise');
    const at = (local: string) => Date.parse(`${local}+01:00`);
    const early = glance(p, at('2026-01-05T04:00:00'));
    expect(early.keyTimes).toEqual([]);
    expect(early.now).toEqual([]);
    expect(early.next).toEqual({ at: '2026-01-05T05:26:59+01:00', events: [{ kind: 'tithi', edge: 'begins', key: 'tritiya', paksha: 'krishna' }] });
    expect(glance(p, at('2026-01-05T06:00:00')).next).toEqual({ at: '2026-01-05T08:54:57+01:00', events: [{ kind: 'nakshatra', edge: 'begins', key: 'ashlesha' }] });
    expect(glance(p, at('2026-01-05T12:00:00')).next).toBeNull();
  });
});

describe('glance in a polar day (midnight sun)', () => {
  it('has no periods or key times, and reports limb changes only', () => {
    const polar = computePanchang({ date: '2026-06-21', location: { latitude: 78.22, longitude: 15.65 }, timeZone: 'Arctic/Longyearbyen' });
    expect(polar.warnings.length).toBeGreaterThan(0);
    const g = glance(polar, Date.parse('2026-06-21T00:30:00+02:00'));
    expect(g.now).toEqual([]);
    expect(g.keyTimes).toEqual([]);
    for (const e of g.next?.events ?? []) expect(['tithi', 'nakshatra']).toContain(e.kind);
  });
});

describe('pakshaDayNumber', () => {
  it('numbers tithis within their paksha', () => {
    expect(pakshaDayNumber(1)).toBe(1);
    expect(pakshaDayNumber(15)).toBe(15);
    expect(pakshaDayNumber(16)).toBe(1);
    expect(pakshaDayNumber(26)).toBe(11);
    expect(pakshaDayNumber(27)).toBe(12);
    expect(pakshaDayNumber(30)).toBe(15);
  });
});
