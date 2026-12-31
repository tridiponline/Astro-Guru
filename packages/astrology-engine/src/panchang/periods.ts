import { at, mod } from '../math';
import {
  CHOGHADIYA_BY_GRAHA,
  CHOGHADIYA_QUALITY,
  DUR_MUHURTAM,
  GULIKA_PART,
  HORA_ORDER,
  RAHU_KAAL_PART,
  VARA_LORDS,
  YAMAGANDA_PART,
  type ChoghadiyaKey,
  type Graha,
  type Quality,
} from './tables';

/**
 * Time periods derived by dividing daytime (sunrise→sunset) and night
 * (sunset→next sunrise) into equal parts. Pure functions of the four
 * boundary instants and the weekday — no astronomy here.
 */

export interface Interval {
  startMs: number;
  endMs: number;
}

export const PERIOD_KEYS = [
  'rahu-kaal',
  'yamaganda',
  'gulika-kaal',
  'abhijit-muhurta',
  'vijaya-muhurta',
  'brahma-muhurta',
  'nishita-muhurta',
  'dur-muhurtam',
] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export interface Period extends Interval {
  key: PeriodKey;
  quality: Quality;
  /** Optional note key, e.g. Abhijit is traditionally not used on Wednesdays. */
  note?: 'not-observed-on-wednesday';
}

export interface ChoghadiyaPeriod extends Interval {
  key: ChoghadiyaKey;
  lord: Graha;
  quality: Quality;
  part: 'day' | 'night';
}

export interface HoraPeriod extends Interval {
  lord: Graha;
  part: 'day' | 'night';
  /** 1–24 counted from sunrise. */
  number: number;
}

export interface DayBoundaries {
  /** Sunrise that begins the Hindu day. */
  sunrise: number;
  sunset: number;
  /** Sunrise that ends the Hindu day. */
  nextSunrise: number;
  /** Sunset of the previous day (needed for Brahma Muhurta). */
  previousSunset: number;
  /** 0 = Sunday … 6 = Saturday (weekday of the sunrise). */
  weekday: number;
}

function slice(start: number, end: number, parts: number, n: number): Interval {
  const len = (end - start) / parts;
  return { startMs: start + (n - 1) * len, endMs: start + n * len };
}

export function dayParts(b: DayBoundaries): Period[] {
  const w = b.weekday;
  const day = (part: number) => slice(b.sunrise, b.sunset, 8, part);
  const dayMuhurta = (n: number) => slice(b.sunrise, b.sunset, 15, n);
  const nightMuhurta = (n: number) => slice(b.sunset, b.nextSunrise, 15, n);
  const prevNightMuhurta = (n: number) => slice(b.previousSunset, b.sunrise, 15, n);

  const periods: Period[] = [
    { key: 'brahma-muhurta', quality: 'auspicious', ...prevNightMuhurta(14) },
    { key: 'rahu-kaal', quality: 'inauspicious', ...day(at(RAHU_KAAL_PART, w)) },
    { key: 'yamaganda', quality: 'inauspicious', ...day(at(YAMAGANDA_PART, w)) },
    { key: 'gulika-kaal', quality: 'inauspicious', ...day(at(GULIKA_PART, w)) },
    {
      key: 'abhijit-muhurta',
      quality: 'auspicious',
      ...dayMuhurta(8),
      ...(w === 3 ? { note: 'not-observed-on-wednesday' as const } : {}),
    },
    { key: 'vijaya-muhurta', quality: 'auspicious', ...dayMuhurta(11) },
    { key: 'nishita-muhurta', quality: 'neutral', ...nightMuhurta(8) },
  ];
  for (const d of at(DUR_MUHURTAM, w)) {
    const iv = d.part === 'day' ? dayMuhurta(d.muhurta) : nightMuhurta(d.muhurta);
    periods.push({ key: 'dur-muhurtam', quality: 'inauspicious', ...iv });
  }
  return periods.sort((a, b2) => a.startMs - b2.startMs);
}

export function choghadiya(b: DayBoundaries): ChoghadiyaPeriod[] {
  const horaIndexOf = (g: Graha) => HORA_ORDER.indexOf(g);
  const dayStart = horaIndexOf(at(VARA_LORDS, b.weekday));
  const nightStart = horaIndexOf(at(VARA_LORDS, (b.weekday + 4) % 7));
  const out: ChoghadiyaPeriod[] = [];
  for (let i = 0; i < 8; i++) {
    const lord = at(HORA_ORDER, mod(dayStart + i, 7));
    const key = CHOGHADIYA_BY_GRAHA[lord]!;
    out.push({ key, lord, quality: CHOGHADIYA_QUALITY[key], part: 'day', ...slice(b.sunrise, b.sunset, 8, i + 1) });
  }
  for (let i = 0; i < 8; i++) {
    const lord = at(HORA_ORDER, mod(nightStart + 5 * i, 7));
    const key = CHOGHADIYA_BY_GRAHA[lord]!;
    out.push({ key, lord, quality: CHOGHADIYA_QUALITY[key], part: 'night', ...slice(b.sunset, b.nextSunrise, 8, i + 1) });
  }
  return out;
}

export function horas(b: DayBoundaries): HoraPeriod[] {
  const start = HORA_ORDER.indexOf(at(VARA_LORDS, b.weekday));
  const out: HoraPeriod[] = [];
  for (let i = 0; i < 24; i++) {
    const lord = at(HORA_ORDER, mod(start + i, 7));
    const iv = i < 12 ? slice(b.sunrise, b.sunset, 12, i + 1) : slice(b.sunset, b.nextSunrise, 12, i - 11);
    out.push({ lord, part: i < 12 ? 'day' : 'night', number: i + 1, ...iv });
  }
  return out;
}
