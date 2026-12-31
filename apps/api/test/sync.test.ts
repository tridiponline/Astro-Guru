import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import type { Hono } from 'hono';
import { defaultAppData } from '@astro-guru/domain';
import { createApp } from '../src/app';
import { createAuth } from '../src/auth';
import { openPglite, type DatabaseHandle } from '../src/db/client';
import { loadEnv } from '../src/env';
import { meRoutes } from '../src/routes/me';

const BASE = 'http://localhost:8787';
let template: PGlite;
let handle: DatabaseHandle;
let app: Hono;

beforeAll(async () => {
  template = new PGlite();
  await openPglite(undefined, template); // migrate once
}, 60_000);
afterAll(async () => {
  await template.close();
});

beforeEach(async () => {
  // clone() is typed as the interface but returns a PGlite instance.
  const client = (await template.clone()) as PGlite;
  handle = await openPglite(undefined, client);
  const auth = createAuth(handle.db, { secret: 'test-secret-'.padEnd(40, 'x'), baseURL: BASE, trustedOrigins: ['http://localhost:3000'] });
  app = createApp({
    corsOrigins: ['http://localhost:3000'],
    extraRoutes: (a) => {
      a.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
      a.route('/v1/me', meRoutes(handle.db, auth));
    },
  });
});
afterEach(async () => {
  await handle.close();
});

async function signUp(email = 'asha@example.com') {
  const res = await app.request(`${BASE}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Asha', email, password: 'correct-horse-battery' }),
  });
  expect(res.status).toBe(200);
  const token = res.headers.get('set-auth-token');
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  expect(token).toBeTruthy();
  return { bearer: { authorization: `Bearer ${token}` }, cookie: cookie! };
}

const put = (headers: Record<string, string>, body: unknown, ifMatch?: string) =>
  app.request(`${BASE}/v1/me/data`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...headers, ...(ifMatch ? { 'if-match': ifMatch } : {}) },
    body: JSON.stringify(body),
  });

describe('accounts and opt-in sync', () => {
  it('requires sign-in', async () => {
    const res = await app.request(`${BASE}/v1/me/data`);
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: 'unauthorized' });
  });

  it('stores, reads and updates the document with optimistic concurrency', async () => {
    const { bearer } = await signUp();
    expect((await app.request(`${BASE}/v1/me/data`, { headers: bearer })).status).toBe(404);

    const doc = defaultAppData();
    const first = await put(bearer, doc);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ revision: 1 });

    // A second device uploading without If-Match must not overwrite silently.
    const blind = await put(bearer, doc);
    expect(blind.status).toBe(409);
    expect(await blind.json()).toMatchObject({ error: 'conflict', revision: 1 });

    const updated = { ...doc, preferences: { ...doc.preferences, language: 'hi' as const } };
    const second = await put(bearer, updated, '"1"');
    expect(await second.json()).toEqual({ revision: 2 });

    const stale = await put(bearer, doc, '1');
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ revision: 2, data: { preferences: { language: 'hi' } } });

    const got = await app.request(`${BASE}/v1/me/data`, { headers: bearer });
    expect(got.headers.get('etag')).toBe('"2"');
    expect(await got.json()).toMatchObject({ revision: 2, data: { preferences: { language: 'hi' } } });
  });

  it('rejects invalid documents', async () => {
    const { bearer } = await signUp();
    const res = await put(bearer, { ...defaultAppData(), schemaVersion: 99 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { issues: unknown[] }).issues.length).toBeGreaterThan(0);
  });

  it('keeps users isolated', async () => {
    const a = await signUp('a@example.com');
    const b = await signUp('b@example.com');
    await put(a.bearer, defaultAppData());
    expect((await app.request(`${BASE}/v1/me/data`, { headers: b.bearer })).status).toBe(404);
  });

  it('works with the browser session cookie too', async () => {
    const { cookie } = await signUp();
    expect((await app.request(`${BASE}/v1/me/data`, { headers: { cookie } })).status).toBe(404);
  });

  it('deleting the account removes the data and ends the session', async () => {
    const { bearer } = await signUp();
    await put(bearer, defaultAppData());
    const del = await app.request(`${BASE}/v1/me`, { method: 'DELETE', headers: bearer });
    expect(del.status).toBe(204);
    expect((await app.request(`${BASE}/v1/me/data`, { headers: bearer })).status).toBe(401);
  });

  it('rejects weak passwords', async () => {
    const res = await app.request(`${BASE}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'X', email: 'x@example.com', password: 'short' }),
    });
    expect(res.status).toBe(400);
  });
});

describe('environment', () => {
  it('fails fast in production without a secret or database', () => {
    expect(() => loadEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@h/db' })).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => loadEnv({ NODE_ENV: 'production', BETTER_AUTH_SECRET: 'x'.repeat(40) })).toThrow(/DATABASE_URL/);
    expect(() => loadEnv({ BETTER_AUTH_SECRET: 'too-short' })).toThrow(/at least 32/);
    expect(loadEnv({ CORS_ORIGINS: 'http://a.test, http://b.test', BETTER_AUTH_SECRET: 'y'.repeat(32) }).corsOrigins).toEqual(['http://a.test', 'http://b.test']);
  });
});
