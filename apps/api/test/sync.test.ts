import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { defaultAppData } from '@astro-guru/domain';
import { createApp } from '../src/app';
import { createAuth } from '../src/auth';
import { withVerifiedClientAddress } from '../src/client-address';
import type { DatabaseHandle } from '../src/db/client';
import { loadEnv } from '../src/env';
import { meRoutes } from '../src/routes/me';
import { openTestDatabases, type TestDatabases } from './support/database';

const BASE = 'http://localhost:8787';
let dbs: TestDatabases;
let handle: DatabaseHandle;
let app: ReturnType<typeof createApp>;
let deleted: string[] = [];

beforeAll(async () => {
  dbs = await openTestDatabases();
}, 60_000);
afterAll(async () => {
  await dbs.dispose();
});

beforeEach(async () => {
  deleted = [];
  handle = await dbs.fresh();
  const auth = createAuth(handle.db, {
    secret: 'test-secret-'.padEnd(40, 'x'),
    baseURL: BASE,
    trustedOrigins: ['http://localhost:3000'],
    onUserDeleted: async (id) => void deleted.push(id),
  });
  app = createApp({
    corsOrigins: ['http://localhost:3000'],
    extraRoutes: (a) => {
      a.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(withVerifiedClientAddress(c.req.raw, c.get('clientAddress'))));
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

/**
 * Sends the requests so that they reach user_data at the same moment (audit
 * TEST-9). Left alone they arrive one after another, because each first checks
 * the session and validates the document, so a read-then-write If-Match update
 * or a check-then-insert first upload failed these tests only in some runs
 * (1 of 10 and 2 of 6). On Postgres a second connection holds an ACCESS
 * EXCLUSIVE lock on user_data until every request is queued behind it, then
 * lets them all go. PGlite has one connection and runs them in turn, so there
 * the test only checks the answers.
 */
async function simultaneously(requests: Array<() => Response | Promise<Response>>): Promise<Response[]> {
  if (dbs.kind === 'pglite') return Promise.all(requests.map((send) => send()));
  const pool = handle.db.$client as Pool;
  const gate = await pool.connect();
  let answers: Promise<Response[]>;
  try {
    await gate.query('BEGIN');
    await gate.query('LOCK TABLE user_data IN ACCESS EXCLUSIVE MODE');
    const gatePid = (await gate.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
    answers = Promise.all(requests.map((send) => send()));
    await vi.waitFor(
      async () => {
        const { rows } = await pool.query<{ queued: number }>('SELECT count(*)::int AS queued FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [gatePid]);
        expect(rows[0]!.queued, 'requests waiting for the lock on user_data').toBe(requests.length);
      },
      { timeout: 10_000, interval: 10 },
    );
  } finally {
    await gate.query('COMMIT');
    gate.release();
  }
  return answers;
}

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

  // On Postgres these reach the table together, on separate pooled
  // connections (see simultaneously); PGlite runs them one after another.
  it('of several simultaneous writes with the same If-Match, exactly one wins', async () => {
    const { bearer } = await signUp();
    const doc = defaultAppData();
    expect((await put(bearer, doc)).status).toBe(200);
    const profile = (id: string) => ({ id, name: id, relation: 'self', birth: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
    const versions = ['a', 'b', 'c', 'd'].map((id) => ({ ...doc, profiles: [profile(id)] }));
    const answers = await simultaneously(versions.map((v) => () => put(bearer, v, '"1"')));
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    const winner = versions[answers.findIndex((r) => r.status === 200)]!;
    const got = (await (await app.request(`${BASE}/v1/me/data`, { headers: bearer })).json()) as { revision: number; data: { profiles: unknown[] } };
    expect(got.revision).toBe(2);
    expect(got.data.profiles).toEqual(winner.profiles);
  });

  it('of several simultaneous first uploads, exactly one is stored', async () => {
    const { bearer } = await signUp();
    const doc = defaultAppData();
    const answers = await simultaneously(['en', 'hi', 'en', 'hi'].map((language) => () => put(bearer, { ...doc, preferences: { ...doc.preferences, language } })));
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    for (const r of answers.filter((a) => a.status === 409)) expect(await r.json()).toMatchObject({ error: 'conflict', revision: 1 });
  });

  it('rejects invalid documents', async () => {
    const { bearer } = await signUp();
    for (const bad of [{ ...defaultAppData(), profiles: 'x' }, { ...defaultAppData(), schemaVersion: 0 }, [1, 2]]) {
      const res = await put(bearer, bad);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { issues: unknown[] }).issues.length).toBeGreaterThan(0);
    }
  });

  it('keeps what a newer app added, and refuses a document that needs a newer server (audit ARCH-02)', async () => {
    const { bearer } = await signUp();
    const doc = defaultAppData();
    const newer = { ...doc, schemaVersion: 2, futureTopLevel: [1], preferences: { ...doc.preferences, futurePref: 'x' } };
    expect((await put(bearer, newer)).status).toBe(200);
    const got = (await (await app.request(`${BASE}/v1/me/data`, { headers: bearer })).json()) as { data: Record<string, unknown> };
    expect(got.data).toMatchObject({ schemaVersion: 2, futureTopLevel: [1], preferences: { futurePref: 'x' } });

    const tooNew = await put(bearer, { ...doc, schemaVersion: 99, minReaderVersion: 99, profiles: 'new shape' }, '1');
    expect(tooNew.status).toBe(422);
    expect(await tooNew.json()).toMatchObject({ error: 'document_too_new' });
  });

  it('rejects text Postgres cannot store, without logging the document', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { bearer } = await signUp();
    const doc = defaultAppData();
    const res = await put(bearer, { ...doc, profiles: [{ id: 'p1', name: 'Bad\u0000Name', relation: 'self', birth: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ message: 'Text must not contain NUL characters' });
    expect(JSON.stringify(log.mock.calls)).not.toContain('Bad');
    log.mockRestore();
  });

  it('rejects lone surrogates and deep nesting with a fixed message, in known and unknown fields (data-layer review)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { bearer } = await signUp();
    const doc = defaultAppData();
    const profile = { id: 'p1', relation: 'self', birth: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const deep = (n: number) => {
      let v: unknown = 'leaf';
      for (let i = 0; i < n; i++) v = { v };
      return v;
    };
    const cases: Array<[unknown, string]> = [
      [{ ...doc, profiles: [{ ...profile, name: 'Bad\uD800Name' }] }, 'Text must be valid Unicode'],
      [{ ...doc, preferences: { ...doc.preferences, futurePref: 'x\uDC00' } }, 'Text must be valid Unicode'],
      [{ ...doc, ['key\uD800']: 1 }, 'Text must be valid Unicode'],
      [{ ...doc, future: deep(40) }, 'The document is nested more than 32 levels deep'],
    ];
    for (const [body, message] of cases) {
      const res = await put(bearer, body);
      expect([res.status, await res.json()]).toEqual([400, expect.objectContaining({ message })]);
    }
    // 20,000 levels: too deep for JSON.stringify, so the body is written by hand.
    const n = 20_000;
    const raw = `${JSON.stringify(doc).slice(0, -1)},"future":${'{"v":'.repeat(n)}"leaf"${'}'.repeat(n)}}`;
    const res = await app.request(`${BASE}/v1/me/data`, { method: 'PUT', headers: { 'content-type': 'application/json', ...bearer }, body: raw });
    expect([res.status, await res.json()]).toEqual([400, expect.objectContaining({ message: 'The document is nested more than 32 levels deep' })]);
    expect(log).not.toHaveBeenCalled();
    // A backslash followed by "u0000" is ordinary text.
    expect((await put(bearer, { ...doc, profiles: [{ ...profile, name: 'C:\\u0000' }], activeProfileId: null })).status).toBe(200);
    log.mockRestore();
  });

  it('answers 422 for a newer document that fails this server’s validation, instead of calling it invalid', async () => {
    const { bearer } = await signUp();
    const doc = defaultAppData();
    const profile = { id: 'p1', name: 'N'.repeat(90), relation: 'self', birth: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const res = await put(bearer, { ...doc, schemaVersion: 2, profiles: [profile], activeProfileId: 'p1' });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: 'document_too_new' });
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
    // Usage counters live outside the cascade and are removed through the hook.
    expect(deleted).toHaveLength(1);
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

const PROD = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://u:p@h/db',
  BETTER_AUTH_SECRET: 'x'.repeat(40),
  BETTER_AUTH_URL: 'https://api.example.org',
  CORS_ORIGINS: 'https://app.example.org',
  SMTP_URL: 'smtps://user:pass@smtp.example.org:465',
  MAIL_FROM: 'Astro Guru <no-reply@example.org>',
} as Record<string, string | undefined>;

describe('environment', () => {
  it('production refuses plain-HTTP or localhost defaults and requires real email (audit SEC-11, SEC-06)', () => {
    expect(() => loadEnv({ ...PROD, BETTER_AUTH_URL: undefined })).toThrow(/https/);
    expect(() => loadEnv({ ...PROD, BETTER_AUTH_URL: 'http://api.example.org' })).toThrow(/https/);
    expect(() => loadEnv({ ...PROD, CORS_ORIGINS: undefined })).toThrow(/CORS_ORIGINS must list the web app/);
    expect(() => loadEnv({ ...PROD, CORS_ORIGINS: '' })).toThrow(/CORS_ORIGINS must list the web app/);
    expect(() => loadEnv({ ...PROD, CORS_ORIGINS: ' , ' })).toThrow(/CORS_ORIGINS must list the web app/);
    expect(() => loadEnv({ ...PROD, CORS_ORIGINS: 'https://app.example.org,http://localhost:3000' })).toThrow(/localhost/);
    expect(() => loadEnv({ ...PROD, CORS_ORIGINS: 'https://localhost' })).toThrow(/localhost/);
    expect(() => loadEnv({ ...PROD, APP_URL: 'http://app.example.org' })).toThrow(/APP_URL/);
    expect(() => loadEnv({ ...PROD, MAIL_TRANSPORT: 'dev-mailbox' })).toThrow(/MAIL_TRANSPORT=smtp/);
    expect(() => loadEnv({ ...PROD, MAIL_TRANSPORT: 'off' })).toThrow(/MAIL_TRANSPORT=smtp/);
    expect(() => loadEnv({ ...PROD, SMTP_URL: undefined })).toThrow(/SMTP_URL/);
    expect(() => loadEnv({ ...PROD, AUTH_REQUIRE_EMAIL_VERIFICATION: 'false' })).toThrow(/cannot be turned off/);
    expect(loadEnv(PROD).trustedOrigins).toEqual(['https://app.example.org', 'astroguru://']);
  });

  it('a public BETTER_AUTH_URL means production rules even without NODE_ENV (security review, finding 3)', () => {
    const { NODE_ENV: _n, ...deployed } = PROD;
    expect(loadEnv(deployed)).toMatchObject({ production: true, MAIL_TRANSPORT: 'smtp', COMPANION_REQUIRE_VERIFIED_EMAIL: true });
    expect(() => loadEnv({ ...deployed, MAIL_TRANSPORT: 'dev-mailbox' })).toThrow(/public address.*development mailbox must never be reachable/);
    expect(() => loadEnv({ ...deployed, DATABASE_URL: undefined })).toThrow(/DATABASE_URL is required when BETTER_AUTH_URL is a public address/);
    expect(() => loadEnv({ BETTER_AUTH_URL: 'https://api.example.org', BETTER_AUTH_SECRET: 'y'.repeat(32) })).toThrow(/public address/);
    // A development server on this machine or the local network (a phone on the same Wi-Fi) keeps development rules.
    for (const url of ['http://localhost:8787', 'http://127.0.0.1:8787', 'http://192.168.1.20:8787', 'http://10.0.2.2:8787', 'http://172.20.0.5:8787', 'http://devbox.local:8787']) {
      expect(loadEnv({ BETTER_AUTH_URL: url, BETTER_AUTH_SECRET: 'y'.repeat(32) })).toMatchObject({ production: false, MAIL_TRANSPORT: 'dev-mailbox' });
    }
    for (const url of ['http://172.32.0.5:8787', 'http://8.8.8.8', 'http://api.example.org']) {
      expect(() => loadEnv({ BETTER_AUTH_URL: url, BETTER_AUTH_SECRET: 'y'.repeat(32) })).toThrow(/public address/);
    }
  });

  it('production SMTP must be encrypted: smtp:// has to upgrade with STARTTLS (security review, finding 9)', () => {
    expect(loadEnv(PROD).SMTP_REQUIRE_TLS).toBe(false); // smtps:// is TLS from the start
    expect(loadEnv({ ...PROD, SMTP_URL: 'smtp://user:pass@smtp.example.org:587' }).SMTP_REQUIRE_TLS).toBe(true);
    const dev = { BETTER_AUTH_SECRET: 'y'.repeat(32), MAIL_TRANSPORT: 'smtp', SMTP_URL: 'smtp://localhost:1025', MAIL_FROM: 'dev <dev@localhost>' };
    expect(loadEnv(dev).SMTP_REQUIRE_TLS).toBe(false); // a local mail catcher
  });

  it('development defaults to the labelled dev mailbox; turning email off turns verification off', () => {
    const dev = { BETTER_AUTH_SECRET: 'y'.repeat(32) };
    expect(loadEnv(dev)).toMatchObject({ MAIL_TRANSPORT: 'dev-mailbox', AUTH_REQUIRE_EMAIL_VERIFICATION: true });
    expect(loadEnv({ ...dev, MAIL_TRANSPORT: 'off' })).toMatchObject({ MAIL_TRANSPORT: 'off', AUTH_REQUIRE_EMAIL_VERIFICATION: false });
    expect(() => loadEnv({ ...dev, MAIL_TRANSPORT: 'off', AUTH_REQUIRE_EMAIL_VERIFICATION: 'true' })).toThrow(/needs a MAIL_TRANSPORT/);
  });

  it('fails fast in production without a secret or database', () => {
    expect(() => loadEnv({ ...PROD, BETTER_AUTH_SECRET: undefined })).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => loadEnv({ ...PROD, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
    expect(loadEnv(PROD)).toMatchObject({ MAIL_TRANSPORT: 'smtp', AUTH_REQUIRE_EMAIL_VERIFICATION: true, APP_URL: 'https://app.example.org' });
    expect(() => loadEnv({ BETTER_AUTH_SECRET: 'too-short' })).toThrow(/at least 32/);
    expect(loadEnv({ CORS_ORIGINS: 'http://a.test, http://b.test', BETTER_AUTH_SECRET: 'y'.repeat(32) }).corsOrigins).toEqual(['http://a.test', 'http://b.test']);
  });

  it('refuses a paid companion open to everyone in production, and defaults to verified, signed-in access', () => {
    const prod = { ...PROD, COMPANION_PROVIDER: 'anthropic' };
    expect(() => loadEnv({ ...prod, COMPANION_ACCESS: 'open' })).toThrow(/not allowed/);
    const env = loadEnv(prod);
    expect(env).toMatchObject({ COMPANION_ACCESS: 'signed-in', COMPANION_REQUIRE_VERIFIED_EMAIL: true, COMPANION_DISABLED: false, COMPANION_DAILY_USD: 5 });
    expect(loadEnv({ ...prod, COMPANION_DISABLED: 'true', COMPANION_DAILY_USD: '0' })).toMatchObject({ COMPANION_DISABLED: true, COMPANION_DAILY_USD: 0 });
    expect(() => loadEnv({ ...prod, COMPANION_DISABLED: 'maybe' })).toThrow();
    expect(() => loadEnv({ ...prod, ADMIN_TOKEN: 'short' })).toThrow(/ADMIN_TOKEN/);
  });
});
