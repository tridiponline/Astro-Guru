import { describe, expect, it } from 'vitest';
import { IANAZone } from 'luxon';
import { allCities, cityToPlace, formatPlace, getCity, nearestCity, searchCities } from '../src/cities/catalog';
import { AppDataSchema, BirthDetailsSchema, PlaceSchema, defaultAppData } from '../src/schemas';

const delhi = { name: 'New Delhi', latitude: 28.6139, longitude: 77.209, timeZone: 'Asia/Kolkata', countryCode: 'IN' };

describe('schemas', () => {
  it('accepts a valid place and rejects bad coordinates or zones', () => {
    expect(PlaceSchema.parse(delhi)).toMatchObject(delhi);
    expect(PlaceSchema.safeParse({ ...delhi, latitude: 91 }).success).toBe(false);
    expect(PlaceSchema.safeParse({ ...delhi, timeZone: 'IST' }).success).toBe(false);
    expect(PlaceSchema.safeParse({ ...delhi, timeZone: 'Mars/Base' }).success).toBe(false);
  });

  it('birth time must be empty exactly when accuracy is unknown', () => {
    expect(BirthDetailsSchema.safeParse({ date: '1990-05-17', time: '06:45', timeAccuracy: 'exact', place: delhi }).success).toBe(true);
    expect(BirthDetailsSchema.safeParse({ date: '1990-05-17', time: null, timeAccuracy: 'unknown', place: delhi }).success).toBe(true);
    expect(BirthDetailsSchema.safeParse({ date: '1990-05-17', time: null, timeAccuracy: 'exact', place: delhi }).success).toBe(false);
    expect(BirthDetailsSchema.safeParse({ date: '1990-05-17', time: '06:45', timeAccuracy: 'unknown', place: delhi }).success).toBe(false);
    expect(BirthDetailsSchema.safeParse({ date: '1990-02-30', time: null, timeAccuracy: 'unknown', place: delhi }).success).toBe(false);
    expect(BirthDetailsSchema.safeParse({ date: '1990-05-17', time: '24:00', timeAccuracy: 'exact', place: delhi }).success).toBe(false);
  });

  it('default app data is valid', () => {
    expect(AppDataSchema.parse(defaultAppData())).toBeTruthy();
  });
});

describe('city catalog (GeoNames)', () => {
  const cities = allCities();

  it('has thousands of cities with valid coordinates, unique ids and valid IANA zones', () => {
    expect(cities.length).toBeGreaterThan(3000);
    expect(cities.filter((c) => c.countryCode === 'IN').length).toBeGreaterThan(500);
    expect(new Set(cities.map((c) => c.id)).size).toBe(cities.length);
    const badZones = [...new Set(cities.map((c) => c.timeZone))].filter((tz) => !IANAZone.isValidZone(tz));
    expect(badZones).toEqual([]);
    for (const c of cities) {
      expect(Math.abs(c.latitude)).toBeLessThanOrEqual(90);
      expect(Math.abs(c.longitude)).toBeLessThanOrEqual(180);
    }
  });

  it('finds cities by former names and without diacritics', () => {
    expect(searchCities('Bombay')[0]?.name).toBe('Mumbai');
    expect(searchCities('madras')[0]?.name).toBe('Chennai');
    expect(searchCities('benares')[0]?.name).toBe('Varanasi');
    expect(searchCities('sao paulo')[0]?.name).toMatch(/S.o Paulo/);
    expect(searchCities('kathmandu')[0]?.timeZone).toBe('Asia/Kathmandu');
    expect(searchCities('pushkar')[0]?.region).toBe('Rajasthan');
  });

  it('ranks exact and prefix matches above substrings, larger cities first', () => {
    const r = searchCities('london', { limit: 5 });
    expect(r[0]).toMatchObject({ name: 'London', countryCode: 'GB' });
    expect(r.some((c) => c.countryCode === 'CA')).toBe(true);
    expect(searchCities('london', { countryCode: 'CA' })[0]?.region).toBe('Ontario');
    expect(searchCities('')).toEqual([]);
  });

  it('finds the nearest city to a coordinate', () => {
    const { city, distanceKm } = nearestCity(19.07, 72.88);
    expect(city.name).toBe('Mumbai');
    expect(distanceKm).toBeLessThan(5);
  });

  it('every catalog city converts to a schema-valid place', () => {
    const invalid = cities.filter((c) => !PlaceSchema.safeParse(cityToPlace(c)).success).map((c) => `${c.name} ${c.timeZone}`);
    expect(invalid).toEqual([]);
  });

  it('converts a city to a valid place', () => {
    const mumbai = searchCities('Mumbai')[0]!;
    const place = PlaceSchema.parse(cityToPlace(mumbai));
    expect(place.geonameId).toBe(mumbai.id);
    expect(getCity(mumbai.id)?.name).toBe('Mumbai');
    expect(formatPlace(place)).toBe('Mumbai, Maharashtra, India');
  });
});
