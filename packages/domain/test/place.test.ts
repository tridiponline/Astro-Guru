import { describe, expect, test } from 'vitest';
import { riseSetOnLocalDay } from '@astro-guru/astrology-engine';
import { coarseCoordinate, coarsePlace, DEVICE_LOCATION_DECIMALS } from '../src/place';
import { getCity, placeNearPosition } from '../src/cities/catalog';

const decimals = (x: number) => (String(x).split('.')[1] ?? '').length;

describe('device positions are rounded to about 1 km', () => {
  test('two decimals, no negative zero, bounds kept', () => {
    expect(DEVICE_LOCATION_DECIMALS).toBe(2);
    expect(coarseCoordinate(25.317_649)).toBe(25.32);
    expect(coarseCoordinate(-33.868_82)).toBe(-33.87);
    expect(coarseCoordinate(83.004_99)).toBe(83);
    expect(Object.is(coarseCoordinate(-0.004), 0)).toBe(true);
    expect(coarseCoordinate(90)).toBe(90);
    expect(coarseCoordinate(-180)).toBe(-180);
    expect(coarseCoordinate(179.999)).toBe(180);
  });

  test('rounding is idempotent and never moves a coordinate by more than 0.005°', () => {
    let seed = 12345;
    const next = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 360 - 180;
    for (let i = 0; i < 20_000; i++) {
      const x = next();
      const once = coarseCoordinate(x);
      expect(coarseCoordinate(once)).toBe(once);
      expect(Math.abs(once - x)).toBeLessThanOrEqual(0.005 + 1e-12);
      expect(decimals(once)).toBeLessThanOrEqual(2);
    }
  });

  test('coarsePlace keeps every other field', () => {
    const place = { name: 'X', timeZone: 'Asia/Kolkata', latitude: 12.971_599, longitude: 77.594_566, extra: 1 };
    expect(coarsePlace(place)).toEqual({ name: 'X', timeZone: 'Asia/Kolkata', latitude: 12.97, longitude: 77.59, extra: 1 });
  });

  test('"use my location" keeps the nearest city for its name and zone, and only a rounded position', () => {
    // A fix about 2 km from the centre of Varanasi (GeoNames 1253405).
    const { place, city, distanceKm } = placeNearPosition(25.331_234, 83.021_987);
    expect(city.id).toBe(1253405);
    expect(place).toMatchObject({ name: city.name, timeZone: 'Asia/Kolkata', geonameId: 1253405, latitude: 25.33, longitude: 83.02 });
    expect(distanceKm).toBeGreaterThan(0);
    expect(getCity(1253405)).toBeDefined();
  });

  test('rounding moves sunrise, sunset, moonrise and moonset by seconds (measured 2.3 s to 41°, 4.6 s at 60°)', () => {
    // Each exact fix sits 0.00499° from the rounded point in both axes: the largest move rounding makes.
    const places = [
      { lat: 0.5, lon: 32.6, tz: 'Africa/Kampala', limit: 2.5 },
      { lat: 12.97, lon: 77.59, tz: 'Asia/Kolkata', limit: 2.5 },
      { lat: 25.32, lon: 83.01, tz: 'Asia/Kolkata', limit: 2.5 },
      { lat: -33.87, lon: 151.21, tz: 'Australia/Sydney', limit: 2.5 },
      { lat: 40.71, lon: -74.0, tz: 'America/New_York', limit: 2.5 },
      { lat: 51.5, lon: -0.12, tz: 'Europe/London', limit: 3.5 },
      { lat: 59.91, lon: 10.75, tz: 'Europe/Oslo', limit: 5 },
    ];
    const dates = ['2026-03-20', '2026-06-21', '2026-09-23', '2026-12-21'];
    const offsets = [0.00499, -0.00499];
    for (const p of places) {
      let worst = 0;
      let compared = 0;
      for (const date of dates) {
        for (const dLat of offsets) {
          for (const dLon of offsets) {
            const exact = { latitude: p.lat + dLat, longitude: p.lon + dLon };
            const rounded = coarsePlace(exact);
            for (const body of ['sun', 'moon'] as const) {
              const a = riseSetOnLocalDay(body, date, p.tz, exact);
              const b = riseSetOnLocalDay(body, date, p.tz, rounded);
              for (const k of ['rise', 'set'] as const) {
                expect(a[k] === null).toBe(b[k] === null);
                if (a[k] !== null && b[k] !== null) {
                  worst = Math.max(worst, Math.abs(a[k]! - b[k]!) / 1000);
                  compared++;
                }
              }
            }
          }
        }
      }
      expect(compared).toBeGreaterThan(50);
      expect(worst, `worst shift at ${p.lat}°`).toBeLessThanOrEqual(p.limit);
    }
  });
});
