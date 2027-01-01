import rows from './cities.json';
import countries from './countries.json';
import type { Place } from '../schemas';
import { coarsePlace } from '../place';

/**
 * City catalog generated from GeoNames (geonames.org, CC BY 4.0) by
 * scripts/build-city-catalog.ts: 3 500+ cities with coordinates and IANA
 * time zones — Indian cities ≥ 100k people, state capitals and pilgrimage
 * towns; South Asia, Gulf and diaspora countries ≥ 100k; elsewhere ≥ 300k
 * and capitals. Attribution: docs/THIRD_PARTY.md.
 */

export const CITY_DATA_ATTRIBUTION = 'City data © GeoNames (geonames.org), CC BY 4.0';

export interface City {
  id: number;
  name: string;
  region: string;
  countryCode: string;
  country: string;
  latitude: number;
  longitude: number;
  timeZone: string;
  population: number;
  formerNames: string[];
}

type Row = [number, string, string, string, number, number, string, number, string];
const COUNTRY_NAMES = countries as Record<string, string>;

let cache: { cities: City[]; byId: Map<number, City>; keys: string[][] } | null = null;

export function normalizeForSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function load() {
  if (!cache) {
    const cities = (rows as unknown as Row[]).map(
      ([id, name, region, cc, lat, lon, tz, pop, alt]): City => ({
        id,
        name,
        region,
        countryCode: cc,
        country: COUNTRY_NAMES[cc] ?? cc,
        latitude: lat,
        longitude: lon,
        timeZone: tz,
        population: pop,
        formerNames: alt ? alt.split('|') : [],
      }),
    );
    cache = {
      cities,
      byId: new Map(cities.map((c) => [c.id, c])),
      keys: cities.map((c) => [c.name, ...c.formerNames].map(normalizeForSearch)),
    };
  }
  return cache;
}

export function allCities(): readonly City[] {
  return load().cities;
}

export function getCity(id: number): City | undefined {
  return load().byId.get(id);
}

export interface CitySearchOptions {
  limit?: number;
  /** Restrict to an ISO country code. */
  countryCode?: string;
}

/**
 * Search by name or former name, ignoring case and diacritics. Ranking:
 * exact match, then prefix match, then word-prefix match, then substring;
 * ties broken by population. "Bombay" finds Mumbai; "sao paulo" finds São Paulo.
 */
export function searchCities(query: string, opts: CitySearchOptions = {}): City[] {
  const q = normalizeForSearch(query);
  if (q.length === 0) return [];
  const { cities, keys } = load();
  const limit = opts.limit ?? 10;
  const scored: Array<{ city: City; score: number }> = [];
  for (let i = 0; i < cities.length; i++) {
    const city = cities[i]!;
    if (opts.countryCode && city.countryCode !== opts.countryCode) continue;
    let best = 0;
    for (const k of keys[i]!) {
      let s = 0;
      if (k === q) s = 4;
      else if (k.startsWith(q)) s = 3;
      else if (k.split(' ').some((w) => w.startsWith(q))) s = 2;
      else if (k.includes(q)) s = 1;
      if (s > best) best = s;
    }
    if (best > 0) scored.push({ city, score: best });
  }
  scored.sort((a, b) => b.score - a.score || b.city.population - a.city.population);
  return scored.slice(0, limit).map((s) => s.city);
}

/** Great-circle distance in km (haversine, mean Earth radius). */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Nearest catalog city to a coordinate (e.g. from device geolocation). */
export function nearestCity(latitude: number, longitude: number): { city: City; distanceKm: number } {
  let best: City | undefined;
  let bestD = Infinity;
  for (const c of load().cities) {
    const d = distanceKm(latitude, longitude, c.latitude, c.longitude);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  if (!best) throw new Error('City catalog is empty');
  return { city: best, distanceKm: bestD };
}

export function cityToPlace(city: City): Place {
  return {
    name: city.name,
    region: city.region || undefined,
    countryCode: city.countryCode,
    latitude: city.latitude,
    longitude: city.longitude,
    timeZone: city.timeZone,
    geonameId: city.id,
  };
}

/**
 * A place for a device position: the nearest catalog city's name, region and
 * time zone, with the device's own coordinates rounded by `coarsePlace`
 * (about 1 km) so that a precise fix is never stored or sent.
 */
export function placeNearPosition(latitude: number, longitude: number): { place: Place; city: City; distanceKm: number } {
  const { city, distanceKm } = nearestCity(latitude, longitude);
  return { place: coarsePlace({ ...cityToPlace(city), latitude, longitude }), city, distanceKm };
}

export function formatPlace(place: Pick<Place, 'name' | 'region' | 'countryCode'>): string {
  const country = place.countryCode ? (COUNTRY_NAMES[place.countryCode] ?? place.countryCode) : undefined;
  return [place.name, place.region, country].filter(Boolean).join(', ');
}
