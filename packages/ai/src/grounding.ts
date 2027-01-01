import {
  addDays,
  computeDaySummary,
  computePanchang,
  localDateOf,
  tithiKey,
  toLocalIso,
  type DaySummary,
  type Panchang,
  type SunriseBoundaryFlag,
} from '@astro-guru/astrology-engine';
import { coarsePlace, type Place } from '@astro-guru/domain';
import { interpolate, lookup } from '@astro-guru/i18n';
import type { ChartContext, CompanionRequest } from './schemas';

/**
 * The companion's grounding: engine output written out as labelled English
 * text (the model replies in the person's language). The same function runs
 * on the server, which sends it to the model, and on the device, which shows
 * the person exactly what the companion was given.
 */

export const COMING_DAYS = 15;

export interface CompanionContext {
  /** The data block: stable for a conversation about one date and place. */
  text: string;
  /** The current local time at the place, sent next to each question rather than in the cached data block. */
  turnNote: string;
  panchang: Panchang;
  comingDays: DaySummary[];
}

/**
 * How the place is named in the prompt. Place names are free text from the
 * device, so a model only ever sees a name the server has checked against
 * the city catalog (see `catalogPlaceLabel`); otherwise the place is
 * described by rounded coordinates alone.
 */
export type PlaceLabel = (place: Place) => string | null;

interface CatalogCity {
  name: string;
  region: string;
  latitude: number;
  longitude: number;
}

/**
 * Names a place only when it is a catalog city (by GeoNames id) whose name
 * and region match and which lies within 100 km of the given coordinates
 * ("use my location" places carry the nearest city's id).
 */
export function catalogPlaceLabel(
  getCity: (id: number) => CatalogCity | undefined,
  distanceKm: (lat1: number, lon1: number, lat2: number, lon2: number) => number,
): PlaceLabel {
  return (place) => {
    const city = place.geonameId ? getCity(place.geonameId) : undefined;
    if (!city || city.name !== place.name || (city.region || '') !== (place.region || '')) return null;
    if (distanceKm(city.latitude, city.longitude, place.latitude, place.longitude) > 100) return null;
    return [city.name, city.region].filter(Boolean).join(', ');
  };
}

/**
 * The device's view of the same rule (it has no catalog loaded): a place
 * picked from the catalog is named, anything else is not. For an honest
 * client this produces the same text as the server.
 */
export const devicePlaceLabel: PlaceLabel = (place) =>
  place.geonameId ? [place.name, place.region].filter(Boolean).map((s) => clean(s!)).join(', ') : null;

export type ContextInput = Pick<CompanionRequest, 'date' | 'place' | 'settings' | 'chart'>;

const name = (key: string) => lookup('en', key);
/** Free text from the device (place names) cannot open or close a tag in the prompt. */
const clean = (s: string) => s.replace(/[<>\r\n]+/g, ' ').trim();

/** "06:45", or "06:45 (2026-01-16)" when the instant falls on another civil date. Seconds are dropped, as on screen. */
function clock(iso: string | null, refDate: string): string {
  if (!iso) return 'none';
  const hm = iso.slice(11, 16);
  const d = iso.slice(0, 10);
  return d === refDate ? hm : `${hm} (${d})`;
}

function offsetText(iso: string): string {
  const off = iso.slice(19).replace(/^\.\d+/, '');
  return off === 'Z' || off === '' ? 'UTC' : `UTC${off}`;
}

/** Whole degrees, as a shared chart carries them. */
const deg = (d: number) => `${Math.floor(d)}°`;

/** "March 2031" from "2031-03". */
function monthText(ym: string): string {
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym.slice(0, 7)}-15T12:00:00Z`));
}

/** Rounded to 0.1° (about 11 km): enough to describe the place, without sending a device's precise location to a model. */
function coord(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}° ${lon >= 0 ? 'E' : 'W'}`;
}

function longDate(date: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

const tithiName = (paksha: 'shukla' | 'krishna', key: string) => `${name(`paksha.${paksha}`)} ${name(`tithi.${key}`)}`;
const tithiOf = (n: number) => tithiName(n <= 15 ? 'shukla' : 'krishna', tithiKey(n));

/**
 * A near-boundary flag (audit CALC-8): the note the screens will show, then
 * which tithis meet at the boundary and on which side of the sunrise, because
 * the times in this block are to the minute and cannot show it.
 */
function boundaryNote(f: SunriseBoundaryFlag): string {
  const text = interpolate(name(`nearBoundary.${f.key}`), { seconds: f.marginSeconds, budget: f.budgetSeconds });
  const sunrise = f.key === 'kshaya-tithi-near-boundary' ? 'the next sunrise' : 'sunrise';
  const side = f.side === 'before-sunrise' ? 'before' : 'after';
  return `${text} (${tithiOf(f.endingTithi)} ends and ${tithiOf(f.beginningTithi)} begins ${f.marginSeconds} s ${side} ${sunrise}.)`;
}
const rashi = (k: string) => name(`rashi.${k}`);
const graha = (k: string) => name(`graha.${k}`);
const nakshatra = (k: string) => name(`nakshatra.${k}`);

function spans<T extends { start: string; end: string }>(list: readonly T[], label: (s: T) => string, ref: string): string {
  return list
    .map((s, i) => `${label(s)} ${i === 0 ? `from ${clock(s.start, ref)} ` : ''}until ${clock(s.end, ref)}`)
    .join('; then ');
}

function panchangSection(p: Panchang, place: Place, settings: ContextInput['settings'], label: PlaceLabel): string[] {
  const ref = p.date;
  const lines: string[] = [];
  const where = label(place);
  const at = coord(place.latitude, place.longitude);
  lines.push(`PANCHANG for ${longDate(p.date)} at ${where ? `${where} (${at})` : `the place at ${at}`}`);
  lines.push('The Hindu day runs from sunrise to the next sunrise; each element lists every value in force during that day.');
  // The same notes the Panchang screen shows (polar regions only).
  for (const w of p.warnings) lines.push(`- Note: ${name(`panchangWarning.${w}`)}`);
  for (const f of p.nearBoundary) lines.push(`- Note: ${boundaryNote(f)}`);
  lines.push(`- Sunrise ${clock(p.sun.sunrise, ref)}; sunset ${clock(p.sun.sunset, ref)}; next sunrise ${clock(p.sun.nextSunrise, ref)}`);
  lines.push(`- Moonrise ${clock(p.moon.moonrise, ref)}; moonset ${clock(p.moon.moonset, ref)}`);
  lines.push(`- Weekday (vara): ${name(`vara.${p.vara.key}`)}; lord ${graha(p.vara.lord)}`);
  lines.push(`- Tithi: ${spans(p.tithi, (t) => `${tithiName(t.paksha, t.key)} (tithi ${t.number} of 30)`, ref)}`);
  lines.push(`- Nakshatra: ${spans(p.nakshatra, (n) => `${nakshatra(n.key)} (lord ${graha(n.lord)})`, ref)}; pada at sunrise ${p.nakshatraPadaAtSunrise}`);
  lines.push(`- Yoga: ${spans(p.yoga, (y) => name(`yoga.${y.key}`), ref)}`);
  lines.push(`- Karana: ${spans(p.karana, (k) => name(`karana.${k.key}`), ref)}`);
  lines.push(`- Moon sign: ${spans(p.moonSign, (s) => rashi(s.key), ref)}`);
  lines.push(`- Sun sign: ${spans(p.sunSign, (s) => rashi(s.key), ref)}`);
  const month = (m: { key: string; adhika: boolean }) => `${m.adhika ? 'Adhika ' : ''}${name(`month.${m.key}`)}`;
  lines.push(
    `- Lunar month: ${month(p.lunarMonth.purnimanta)} (purnimanta) / ${month(p.lunarMonth.amanta)} (amanta); the person's app uses ${settings.lunarMonthSystem}`,
  );
  lines.push(`- Vikram Samvat ${p.samvat.vikram}; Shaka Samvat ${p.samvat.shaka}; ritu (lunar) ${name(`ritu.${p.ritu}`)}; ayana ${name(`ayana.${p.ayana}`)} (tropical), ${name(`ayana.${p.ayanaSidereal}`)} (sidereal, as most printed Panchangs count it)`);
  if (p.periods.length) {
    lines.push('Time periods (traditional guidance):');
    for (const t of p.periods) {
      const note = t.note ? `; ${name(`periodNote.${t.note}`).toLowerCase()}` : '';
      lines.push(`- ${name(`period.${t.key}`)} (${name(`quality.${t.quality}`).toLowerCase()}${note}): ${clock(t.start, ref)}–${clock(t.end, ref)}`);
    }
  }
  for (const part of ['day', 'night'] as const) {
    const list = p.choghadiya.filter((c) => c.part === part);
    if (list.length) {
      lines.push(
        `Choghadiya (${part}): ${list.map((c) => `${name(`choghadiya.${c.key}`)} (${name(`quality.${c.quality}`).toLowerCase()}) ${clock(c.start, ref)}–${clock(c.end, ref)}`).join('; ')}`,
      );
    }
  }
  const riseSet = settings.riseSet === 'upper-limb-refracted' ? 'upper limb of the Sun on the horizon with standard refraction' : 'centre of the Sun on the horizon without refraction';
  lines.push(`Method: ${p.method.ayanamsa.system[0]!.toUpperCase()}${p.method.ayanamsa.system.slice(1)} ayanamsa ${p.method.ayanamsa.dms}; sunrise and sunset use the ${riseSet}; ephemeris ${p.method.ephemeris}.`);
  return lines;
}

function comingDaysSection(days: readonly DaySummary[]): string[] {
  if (!days.length) return [];
  return [
    `COMING DAYS at the same place (tithi and nakshatra in force at each sunrise; observances such as Ekadashi follow the sunrise tithi, and a second tithi listed for a day is kshaya, beginning and ending before the next sunrise):`,
    ...days.map(
      (d) =>
        `- ${d.date} ${name(`vara.${d.vara}`).split(' ')[0]}: ${d.tithis.map((t) => tithiName(t.paksha, t.key)).join(' and ')}; ${nakshatra(d.nakshatra)}${d.nearBoundary.map((f) => `. Note: ${boundaryNote(f)}`).join('')}`,
    ),
  ];
}

function chartSection(c: ChartContext): string[] {
  const lines: string[] = [];
  lines.push(
    'BIRTH CHART the person chose to share for this conversation (calculated on their device; their name, birth date, birth time and birth place are not included).',
  );
  lines.push(`Sidereal positions (Lahiri ayanamsa) in whole degrees within the sign, ${c.method.nodes} lunar nodes, whole-sign houses.`);
  if (!c.timeKnown) {
    lines.push(
      'The birth time is not known: there is no ascendant, no houses from the ascendant and no dasha. Positions are for local noon; houses are counted from the Moon’s sign (Chandra lagna).',
    );
  }
  if (c.ascendant) {
    const a = c.ascendant;
    lines.push(`- Ascendant (Lagna): ${rashi(a.rashi)} ${deg(a.degreeInSign)}, ${nakshatra(a.nakshatra)} pada ${a.pada}, navamsa ${rashi(a.navamsa)}`);
  }
  for (const g of c.grahas) {
    if (g.graha === 'moon' && c.moonDayRange) {
      lines.push(
        `- ${graha('moon')}: exact position unknown without a birth time; that day it moved through ${c.moonDayRange.nakshatras.map(nakshatra).join(' → ')}, in ${c.moonDayRange.rashis.map(rashi).join(' → ')}`,
      );
      continue;
    }
    const house = g.house !== null ? `, house ${g.house}` : '';
    lines.push(
      `- ${graha(g.graha)}: ${rashi(g.rashi)} ${deg(g.degreeInSign)}, ${nakshatra(g.nakshatra)} pada ${g.pada}${house}, navamsa ${rashi(g.navamsa)}${g.retrograde ? ', retrograde' : ''}`,
    );
  }
  lines.push(`Houses (counted from the ${c.housesFrom === 'ascendant' ? 'ascendant' : 'Moon’s sign'}):`);
  for (const h of c.houses) {
    lines.push(`- House ${h.number}: ${rashi(h.rashi)}, lord ${graha(h.lord)}; ${h.grahas.length ? h.grahas.map(graha).join(', ') : 'no grahas'}`);
  }
  if (c.dasha) {
    const d = c.dasha;
    const lord = d.mahadashas[0]!.lord;
    const span = (p: { start: string; end: string }) => `${monthText(p.start)} to ${monthText(p.end)}`;
    lines.push(
      `Vimshottari dasha (a year is ${c.method.dashaYearDays} days; dates to the month): the Moon was in ${nakshatra(d.moonNakshatra)} at birth, so the ${graha(lord)} period was already under way at birth.`,
    );
    if (d.current) {
      const sub = d.current.antardasha ? `; ${graha(d.current.antardasha.lord)} antardasha ${span(d.current.antardasha)}` : '';
      lines.push(`- Current: ${graha(d.current.mahadasha.lord)} mahadasha ${span(d.current.mahadasha)}${sub}`);
    }
    lines.push(
      `- Mahadashas: ${d.mahadashas.map((m, i) => (i === 0 ? `${graha(m.lord)} until ${monthText(m.end)}` : `${graha(m.lord)} ${span(m)}`)).join('; ')}`,
    );
  }
  if (c.warnings.length) {
    lines.push(`Notes shown with this chart: ${c.warnings.map((w) => name(`kundli.warning.${w}`)).join(' ')}`);
  }
  return lines;
}

/** Computes the Panchang and the coming days on the engine and writes the grounding text. */
export function buildCompanionContext(
  input: ContextInput,
  nowMs: number,
  opts: { comingDays?: number; placeLabel?: PlaceLabel } = {},
): CompanionContext {
  const { date, settings } = input;
  // Positions are used to about 1 km (see coarsePlace), so the device's preview and the server agree even for places saved before rounding.
  const place = coarsePlace(input.place);
  const location = { latitude: place.latitude, longitude: place.longitude };
  const panchang = computePanchang({ date, location, timeZone: place.timeZone, options: { riseSet: settings.riseSet } });
  const count = opts.comingDays ?? COMING_DAYS;
  const comingDays = Array.from({ length: count }, (_, i) => computeDaySummary(addDays(date, i + 1), location, place.timeZone, settings.riseSet));
  const nowLocal = toLocalIso(nowMs, place.timeZone);
  const header = [
    'Calculated by the Astro Guru engine. All times are 24-hour local times at the place below' +
      ` (${place.timeZone}, ${offsetText(nowLocal)} now; offsets can differ on other dates).`,
  ];
  const sections = [header, panchangSection(panchang, place, settings, opts.placeLabel ?? devicePlaceLabel), comingDaysSection(comingDays)];
  if (input.chart) sections.push(chartSection(input.chart));
  return {
    text: sections.map((s) => s.join('\n')).join('\n\n'),
    turnNote: `Current local time at the place: ${localDateOf(nowMs, place.timeZone)} ${nowLocal.slice(11, 16)}.`,
    panchang,
    comingDays,
  };
}
