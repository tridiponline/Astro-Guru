import { Hono } from 'hono';
import { z } from 'zod';
import { computePanchang, computePanchangRange, findMuhurat, PERIOD_KEYS, TITHI_KEYS } from '@astro-guru/astrology-engine';
import { buildIcs, IanaTimeZoneSchema, CivilDateSchema, MuhuratRequestSchema, panchangToEvents } from '@astro-guru/domain';
import { CITY_DATA_ATTRIBUTION, searchCities } from '@astro-guru/domain/cities';
import { isLocale, lookup, type Locale } from '@astro-guru/i18n';
import { zv } from '../http';

/**
 * Public, stateless calculation endpoints. Results are deterministic for a
 * given date and place, so they are cacheable. No personal data is stored or
 * logged.
 */

const PlaceQuery = {
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  tz: IanaTimeZoneSchema,
  riseSet: z.enum(['upper-limb-refracted', 'center-unrefracted']).default('upper-limb-refracted'),
};

const PanchangQuery = z.object({ date: CivilDateSchema, ...PlaceQuery });
const RangeQuery = z.object({ start: CivilDateSchema, days: z.coerce.number().int().min(1).max(45), ...PlaceQuery });

const csv = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : []))
    .pipe(z.array(z.enum(values)).max(values.length));

const IcsQuery = RangeQuery.extend({
  days: z.coerce.number().int().min(1).max(366),
  periods: csv(PERIOD_KEYS),
  tithis: csv(TITHI_KEYS),
  lang: z.string().default('en').refine(isLocale, 'Unsupported language'),
  place: z.string().trim().min(1).max(120).default('Selected place'),
});

const CityQuery = z.object({
  q: z.string().trim().min(1).max(80),
  limit: z.coerce.number().int().min(1).max(25).default(10),
  country: z.string().length(2).toUpperCase().optional(),
});

const CACHE_DAY = 'public, max-age=86400, stale-while-revalidate=604800';

export const publicRoutes = new Hono()
  .get('/panchang', zv('query', PanchangQuery), (c) => {
    const q = c.req.valid('query');
    const p = computePanchang({
      date: q.date,
      location: { latitude: q.lat, longitude: q.lon },
      timeZone: q.tz,
      options: { riseSet: q.riseSet },
    });
    c.header('Cache-Control', CACHE_DAY);
    return c.json(p);
  })
  .get('/panchang/range', zv('query', RangeQuery), (c) => {
    const q = c.req.valid('query');
    const days = computePanchangRange({
      startDate: q.start,
      days: q.days,
      location: { latitude: q.lat, longitude: q.lon },
      timeZone: q.tz,
      options: { riseSet: q.riseSet },
    });
    c.header('Cache-Control', CACHE_DAY);
    return c.json({ days });
  })
  .get('/cities', zv('query', CityQuery), (c) => {
    const q = c.req.valid('query');
    c.header('Cache-Control', CACHE_DAY);
    return c.json({ cities: searchCities(q.q, { limit: q.limit, countryCode: q.country }), attribution: CITY_DATA_ATTRIBUTION });
  })
  .get('/calendar.ics', zv('query', IcsQuery), (c) => {
    const q = c.req.valid('query');
    const lang = q.lang as Locale;
    const days = computePanchangRange({
      startDate: q.start,
      days: q.days,
      location: { latitude: q.lat, longitude: q.lon },
      timeZone: q.tz,
      options: { riseSet: q.riseSet },
    });
    const events = panchangToEvents(days, {
      periods: q.periods,
      tithis: q.tithis,
      label: (key) => lookup(lang, key),
      placeName: q.place,
      footer: `${lookup(lang, 'disclaimer.observance')} — Astro Guru (Lahiri ayanamsa)`,
    });
    const ics = buildIcs(events, { calendarName: `${lookup(lang, 'app.name')} — ${q.place}` });
    return c.body(ics, 200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="astro-guru-${q.start}.ics"`,
      'Cache-Control': CACHE_DAY,
    });
  })
  .post('/muhurat', zv('json', MuhuratRequestSchema), (c) => {
    const q = c.req.valid('json');
    const result = findMuhurat({
      startDate: q.startDate,
      days: q.days,
      location: { latitude: q.latitude, longitude: q.longitude },
      timeZone: q.timeZone,
      criteria: q.criteria,
      options: q.riseSet ? { riseSet: q.riseSet } : undefined,
    });
    return c.json(result);
  });
