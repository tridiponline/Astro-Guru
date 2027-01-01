import { describe, expect, it } from 'vitest';
import { computePanchang } from '@astro-guru/astrology-engine';
import { glance, pakshaDayNumber } from '../src';

const VARANASI = { latitude: 25.31668, longitude: 83.01041 };
const TZ = 'Asia/Kolkata';
const jan15 = computePanchang({ date: '2026-01-15', location: VARANASI, timeZone: TZ });
const jan16 = computePanchang({ date: '2026-01-16', location: VARANASI, timeZone: TZ });
const at = (iso: string) => Date.parse(iso);
const hhmm = (iso: string) => iso.slice(11, 16);

describe('glance', () => {
  it('has only key times on a day other than today', () => {
    const g = glance(jan15, null);
    expect(g.now).toEqual([]);
    expect(g.next).toBeNull();
    expect(g.keyTimes.map((x) => x.key)).toEqual(['abhijit-muhurta', 'rahu-kaal']);
    // key times are engine output, untouched
    expect(g.keyTimes[1]).toEqual(jan15.periods.find((x) => x.key === 'rahu-kaal'));
  });

  it('07:00: inside Yamaganda and Shubh; next change at 8:05 am', () => {
    const g = glance(jan15, at('2026-01-15T07:00:00+05:30'));
    expect(g.now.map((x) => [x.kind, x.key])).toEqual([
      ['period', 'yamaganda'],
      ['choghadiya', 'shubh'],
      ['hora', 'jupiter'],
    ]);
    expect(g.now[0]).toMatchObject({ quality: 'inauspicious', start: jan15.sun.sunrise });
    expect(hhmm(g.next!.at)).toBe('08:05');
    expect(g.next!.events).toEqual([
      { kind: 'period', edge: 'ends', key: 'yamaganda', quality: 'inauspicious' },
      { kind: 'choghadiya', edge: 'begins', key: 'rog', quality: 'inauspicious' },
    ]);
  });

  it('12:30: Labh and the Saturn hora; Rahu Kaal and Amrit begin together next', () => {
    const g = glance(jan15, at('2026-01-15T12:30:00+05:30'));
    expect(g.now.map((x) => [x.kind, x.key])).toEqual([
      ['choghadiya', 'labh'],
      ['hora', 'saturn'],
    ]);
    expect(hhmm(g.next!.at)).toBe('13:27');
    expect(g.next!.events).toEqual([
      { kind: 'period', edge: 'begins', key: 'rahu-kaal', quality: 'inauspicious' },
      { kind: 'choghadiya', edge: 'begins', key: 'amrit', quality: 'auspicious' },
    ]);
  });

  it('23:00: night Choghadiya; hora changes are never the next change', () => {
    const g = glance(jan15, at('2026-01-15T23:00:00+05:30'));
    expect(g.now.map((x) => [x.kind, x.key])).toEqual([
      ['choghadiya', 'kaal'],
      ['hora', 'sun'],
    ]);
    // The Sun hora ends at 23:01, but the next reported change is Nishita at 23:40.
    expect(hhmm(g.next!.at)).toBe('23:40');
    expect(g.next!.events).toEqual([{ kind: 'period', edge: 'begins', key: 'nishita-muhurta', quality: 'neutral' }]);
  });

  it('reports limb changes as the following span beginning', () => {
    const g = glance(jan15, at('2026-01-15T20:00:00+05:30'));
    expect(hhmm(g.next!.at)).toBe('20:16');
    expect(g.next!.events).toEqual([{ kind: 'tithi', edge: 'begins', key: 'trayodashi', paksha: 'krishna' }]);
  });

  it('before sunrise the night Choghadiya and Hora come from the previous day', () => {
    const now = at('2026-01-16T02:00:00+05:30');
    const without = glance(jan16, now);
    expect(without.now).toEqual([]);
    const g = glance(jan16, now, jan15);
    expect(g.now.map((x) => [x.kind, x.key])).toEqual([
      ['choghadiya', 'udveg'],
      ['hora', 'moon'],
    ]);
    const chog = jan15.choghadiya.find((x) => x.key === 'udveg' && x.part === 'night')!;
    expect(g.now[0]).toMatchObject({ start: chog.start, end: chog.end });
    expect(hhmm(g.next!.at)).toBe('03:26');
    expect(g.next!.events).toEqual([{ kind: 'choghadiya', edge: 'begins', key: 'shubh', quality: 'auspicious' }]);
    // key times are always those of the day shown
    expect(g.keyTimes.map((x) => x.start.slice(0, 10))).toEqual(['2026-01-16', '2026-01-16']);
  });

  it('after midnight, periods of the previous day still in force are listed once', () => {
    const g = glance(jan16, at('2026-01-16T00:10:00+05:30'), jan15);
    expect(g.now.filter((x) => x.kind === 'period').map((x) => x.key)).toEqual(['nishita-muhurta']);
    const doubled = glance(jan16, at('2026-01-16T00:10:00+05:30'), { ...jan15, periods: [...jan15.periods, ...jan15.periods] });
    expect(doubled.now).toEqual(g.now);
  });

  it('before sunrise, sunrise itself is a candidate', () => {
    const g = glance(jan16, at('2026-01-16T06:00:00+05:30'), jan15);
    expect(g.now.filter((x) => x.kind === 'period')).toEqual([]);
    expect(g.now.map((x) => x.kind)).toEqual(['choghadiya', 'hora']);
    expect(g.next!.at).toBe(jan16.sun.sunrise);
    expect(g.next!.events.at(-1)).toEqual({ kind: 'sunrise' });
    expect(g.next!.events.filter((e) => e.kind === 'choghadiya')).toEqual([
      { kind: 'choghadiya', edge: 'begins', key: jan16.choghadiya[0]!.key, quality: jan16.choghadiya[0]!.quality },
    ]);
  });

  it('polar day: no periods or key times, only limb changes', () => {
    const polar = computePanchang({ date: '2026-06-21', location: { latitude: 78.22, longitude: 15.65 }, timeZone: 'Arctic/Longyearbyen' });
    expect(polar.warnings.length).toBeGreaterThan(0);
    const g = glance(polar, at('2026-06-21T00:30:00+02:00'));
    expect(g.now).toEqual([]);
    expect(g.keyTimes).toEqual([]);
    for (const e of g.next?.events ?? []) expect(['tithi', 'nakshatra']).toContain(e.kind);
  });
});

describe('pakshaDayNumber', () => {
  it('counts 1–15 within each paksha', () => {
    expect(pakshaDayNumber(1)).toBe(1);
    expect(pakshaDayNumber(11)).toBe(11);
    expect(pakshaDayNumber(15)).toBe(15);
    expect(pakshaDayNumber(16)).toBe(1);
    expect(pakshaDayNumber(26)).toBe(11);
    expect(pakshaDayNumber(30)).toBe(15);
  });
});
