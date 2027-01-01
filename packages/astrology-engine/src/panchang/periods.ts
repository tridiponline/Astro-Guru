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
 * boundary instants and the weekday — no astronomy here. A boundary that does
 * not exist (polar day or night, see `PanchangWarning`) is null, and only the
 * periods that need it are left out.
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
  /** First sunset after the sunrise; null when the Sun stays up (daytime and night periods are omitted). */
  sunset: number | null;
  /** Sunrise that ends the Hindu day; null when the Sun stays down (night periods are omitted). */
  nextSunrise: number | null;
  /** Sunset that began the night before the sunrise (needed for Brahma Muhurta); null omits it. */
  previousSunset: number | null;
  /** 0 = Sunday … 6 = Saturday (weekday of the sunrise). */
  weekday: number;
}

function slice(start: number, end: number, parts: number, n: number): Interval {
  const len = (end - start) / parts;
  return { startMs: start + (n - 1) * len, endMs: start + n * len };
}

/** Daytime (sunrise→sunset) and night (sunset→next sunrise), each null when it cannot be divided. */
function halves(b: DayBoundaries): { day: Interval | null; night: Interval | null } {
  return {
    day: b.sunset !== null ? { startMs: b.sunrise, endMs: b.sunset } : null,
    night: b.sunset !== null && b.nextSunrise !== null ? { startMs: b.sunset, endMs: b.nextSunrise } : null,
  };
}

/**
 * Brahma Muhurta: the 14th of the 15 muhurtas of a night (sunset → sunrise),
 * the one that ends one muhurta before the sunrise.
 */
export function brahmaMuhurta(nightStartMs: number, nightEndMs: number): Period {
  return { key: 'brahma-muhurta', quality: 'auspicious', ...slice(nightStartMs, nightEndMs, 15, 14) };
}

export function dayParts(b: DayBoundaries): Period[] {
  const w = b.weekday;
  const { day, night } = halves(b);
  const periods: Period[] = [];
  // The Panchang's own Brahma Muhurta is in the night before its sunrise.
  if (b.previousSunset !== null) periods.push(brahmaMuhurta(b.previousSunset, b.sunrise));
  if (day) {
    const part = (n: number) => slice(day.startMs, day.endMs, 8, n);
    const muhurta = (n: number) => slice(day.startMs, day.endMs, 15, n);
    periods.push(
      { key: 'rahu-kaal', quality: 'inauspicious', ...part(at(RAHU_KAAL_PART, w)) },
      { key: 'yamaganda', quality: 'inauspicious', ...part(at(YAMAGANDA_PART, w)) },
      { key: 'gulika-kaal', quality: 'inauspicious', ...part(at(GULIKA_PART, w)) },
      {
        key: 'abhijit-muhurta',
        quality: 'auspicious',
        ...muhurta(8),
        ...(w === 3 ? { note: 'not-observed-on-wednesday' as const } : {}),
      },
      { key: 'vijaya-muhurta', quality: 'auspicious', ...muhurta(11) },
    );
  }
  if (night) periods.push({ key: 'nishita-muhurta', quality: 'neutral', ...slice(night.startMs, night.endMs, 15, 8) });
  for (const d of at(DUR_MUHURTAM, w)) {
    const half = d.part === 'day' ? day : night;
    if (half) periods.push({ key: 'dur-muhurtam', quality: 'inauspicious', ...slice(half.startMs, half.endMs, 15, d.muhurta) });
  }
  return periods.sort((a, b2) => a.startMs - b2.startMs);
}

export function choghadiya(b: DayBoundaries): ChoghadiyaPeriod[] {
  const horaIndexOf = (g: Graha) => HORA_ORDER.indexOf(g);
  const dayStart = horaIndexOf(at(VARA_LORDS, b.weekday));
  const nightStart = horaIndexOf(at(VARA_LORDS, (b.weekday + 4) % 7));
  const { day, night } = halves(b);
  const out: ChoghadiyaPeriod[] = [];
  for (let i = 0; day && i < 8; i++) {
    const lord = at(HORA_ORDER, mod(dayStart + i, 7));
    const key = CHOGHADIYA_BY_GRAHA[lord]!;
    out.push({ key, lord, quality: CHOGHADIYA_QUALITY[key], part: 'day', ...slice(day.startMs, day.endMs, 8, i + 1) });
  }
  for (let i = 0; night && i < 8; i++) {
    const lord = at(HORA_ORDER, mod(nightStart + 5 * i, 7));
    const key = CHOGHADIYA_BY_GRAHA[lord]!;
    out.push({ key, lord, quality: CHOGHADIYA_QUALITY[key], part: 'night', ...slice(night.startMs, night.endMs, 8, i + 1) });
  }
  return out;
}

export function horas(b: DayBoundaries): HoraPeriod[] {
  const start = HORA_ORDER.indexOf(at(VARA_LORDS, b.weekday));
  const { day, night } = halves(b);
  const out: HoraPeriod[] = [];
  for (let i = 0; i < 24; i++) {
    const half = i < 12 ? day : night;
    if (!half) continue;
    const lord = at(HORA_ORDER, mod(start + i, 7));
    out.push({ lord, part: i < 12 ? 'day' : 'night', number: i + 1, ...slice(half.startMs, half.endMs, 12, (i % 12) + 1) });
  }
  return out;
}
