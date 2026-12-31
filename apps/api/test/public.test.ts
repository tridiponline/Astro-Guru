import { describe, expect, it } from 'vitest';
import ICAL from 'ical.js';
import { computePanchangRange, findMuhurat, type MuhuratResult, type Panchang } from '@astro-guru/astrology-engine';
import { createApp } from '../src/app';
import { findMuhuratInChunks, panchangRangeInChunks } from '../src/routes/public';

const app = createApp({ corsOrigins: ['http://localhost:3000'], computeRateLimitPerMinute: 1000, computeDaysPerMinute: 100_000 });
const DELHI = 'lat=28.6139&lon=77.209&tz=Asia/Kolkata';

describe('public calculation API', () => {
  it('GET /health', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('GET /v1/panchang returns the engine result with method and cache headers', async () => {
    const res = await app.request(`/v1/panchang?date=2026-01-15&${DELHI}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('max-age=86400');
    const p = (await res.json()) as Panchang;
    expect(p.vara.key).toBe('thursday');
    expect(p.tithi[0]?.key).toBe('dwadashi');
    expect(p.method.ayanamsa.system).toBe('lahiri');
    expect(p.sun.sunrise).toBe('2026-01-15T07:14:58+05:30');
  });

  it('rejects invalid input with structured issues', async () => {
    const res = await app.request('/v1/panchang?date=2026-02-30&lat=200&lon=77&tz=IST');
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; issues: Array<{ path: string }> };
    expect(body.error).toBe('invalid_request');
    expect(body.issues.map((i) => i.path).sort()).toEqual(['date', 'lat', 'tz']);
  });

  it('GET /v1/panchang/range returns consecutive days (max 45)', async () => {
    const res = await app.request(`/v1/panchang/range?start=2026-01-12&days=3&${DELHI}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { days: Panchang[] };
    expect(body.days.map((d) => d.date)).toEqual(['2026-01-12', '2026-01-13', '2026-01-14']);
    expect((await app.request(`/v1/panchang/range?start=2026-01-12&days=46&${DELHI}`)).status).toBe(400);
  });

  it('GET /v1/cities searches the catalog with attribution', async () => {
    const res = await app.request('/v1/cities?q=bombay&limit=3');
    const body = (await res.json()) as { cities: Array<{ name: string }>; attribution: string };
    expect(body.cities[0]?.name).toBe('Mumbai');
    expect(body.attribution).toContain('GeoNames');
  });

  it('GET /v1/calendar.ics downloads a valid calendar in the requested language', async () => {
    const res = await app.request(`/v1/calendar.ics?start=2026-01-12&days=7&${DELHI}&periods=rahu-kaal&tithis=ekadashi&lang=hi&place=New%20Delhi`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/calendar');
    expect(res.headers.get('content-disposition')).toContain('attachment; filename="astro-guru-2026-01-12.ics"');
    const comp = new ICAL.Component(ICAL.parse(await res.text()));
    const summaries = comp.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v).summary);
    expect(summaries.filter((s) => s === 'राहु काल')).toHaveLength(7);
    expect(summaries).toContain('एकादशी (कृष्ण पक्ष)');
    expect((await app.request(`/v1/calendar.ics?start=2026-01-12&days=7&${DELHI}&periods=bogus`)).status).toBe(400);
  });

  it('sets security headers and CORS for allowed origins only', async () => {
    const ok = await app.request('/health', { headers: { Origin: 'http://localhost:3000' } });
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
    const bad = await app.request('/health', { headers: { Origin: 'https://evil.example' } });
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rate-limits calculation endpoints', async () => {
    const limited = createApp({ corsOrigins: [], computeRateLimitPerMinute: 2 });
    const url = `/v1/panchang?date=2026-01-15&${DELHI}`;
    expect((await limited.request(url)).status).toBe(200);
    expect((await limited.request(url)).status).toBe(200);
    const third = await limited.request(url);
    expect(third.status).toBe(429);
    expect(third.headers.get('retry-after')).toBeTruthy();
  });

  it('rate-limits every lookup endpoint, including city search', async () => {
    const limited = createApp({ corsOrigins: [], computeRateLimitPerMinute: 1 });
    expect((await limited.request('/v1/cities?q=pune')).status).toBe(200);
    expect((await limited.request('/v1/cities?q=pune')).status).toBe(429);
  });

  it('charges multi-day requests per computed day', async () => {
    const limited = createApp({ corsOrigins: [], computeDaysPerMinute: 62 });
    expect((await limited.request(`/v1/calendar.ics?start=2026-01-01&days=40&${DELHI}`)).status).toBe(200);
    const res = await limited.request(`/v1/calendar.ics?start=2026-02-10&days=30&${DELHI}`);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('runs only a few CPU-heavy requests at once and yields between chunks', async () => {
    const gated = createApp({ corsOrigins: [], computeRateLimitPerMinute: 1000, computeDaysPerMinute: 100_000, maxHeavyConcurrent: 1 });
    const year = gated.request(`/v1/calendar.ics?start=2026-01-01&days=120&${DELHI}`);
    // While the long export runs, a cheap request is still answered (the event loop is not blocked)…
    const started = Date.now();
    const health = await gated.request('/health');
    expect(health.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(500);
    // …and a second heavy request is turned away instead of queueing.
    const second = await gated.request(`/v1/panchang/range?start=2026-01-01&days=3&${DELHI}`);
    expect(second.status).toBe(503);
    expect(second.headers.get('retry-after')).toBeTruthy();
    expect((await year).status).toBe(200);
    expect((await gated.request(`/v1/panchang/range?start=2026-01-01&days=3&${DELHI}`)).status).toBe(200);
  });

  it('computes ranges and Muhurat searches in chunks with results identical to one pass', async () => {
    const place = { location: { latitude: 28.6139, longitude: 77.209 }, timeZone: 'Asia/Kolkata' };
    const range = { ...place, startDate: '2026-03-25', days: 17 };
    expect(await panchangRangeInChunks(range)).toEqual(computePanchangRange(range));
    const search = { ...place, startDate: '2026-03-25', days: 17, criteria: { excludeWeekdays: ['tuesday' as const], preferPeriods: ['abhijit-muhurta' as const] } };
    expect(await findMuhuratInChunks(search)).toEqual(findMuhurat(search));
    await expect(findMuhuratInChunks({ ...search, days: 63 })).rejects.toThrow(RangeError);
  });

  it('strips control characters from the calendar name', async () => {
    const res = await app.request(`/v1/calendar.ics?start=2026-01-12&days=1&${DELHI}&place=${encodeURIComponent('Delhi\r\nX-INJECTED:1\rBEGIN:VEVENT')}`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toMatch(/^X-INJECTED/m);
    expect(text).not.toMatch(/\r(?!\n)/);
    expect(text).toContain('X-WR-CALNAME:Astro Guru — Delhi X-INJECTED:1 BEGIN:VEVENT');
  });

  it('returns JSON 404 for unknown routes', async () => {
    const res = await app.request('/v1/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: 'not_found' });
  });
});

describe('POST /v1/muhurat', () => {
  const body = { startDate: '2026-01-15', days: 2, latitude: 28.6139, longitude: 77.209, timeZone: 'Asia/Kolkata' };
  const post = (b: unknown) => app.request('/v1/muhurat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

  it('returns the engine result with criteria and method', async () => {
    const res = await post({ ...body, criteria: { excludeTithis: [] } });
    expect(res.status).toBe(200);
    const r = (await res.json()) as MuhuratResult;
    expect(r).toEqual(findMuhurat({ startDate: body.startDate, days: 2, location: { latitude: body.latitude, longitude: body.longitude }, timeZone: body.timeZone, criteria: { excludeTithis: [] } }));
    expect(r.windows.length).toBeGreaterThan(0);
    expect(r.method.rules).toContain('abhijit-wednesday');
  });

  it('rejects invalid criteria with structured issues', async () => {
    const res = await post({ ...body, days: 63, criteria: { avoidPeriods: ['bad-luck'] } });
    expect(res.status).toBe(400);
    const b = (await res.json()) as { issues: Array<{ path: string }> };
    expect(b.issues.map((i) => i.path).sort()).toEqual(['criteria.avoidPeriods.0', 'days']);
  });
});
