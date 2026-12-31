import { afterEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { safeAuthLog } from '../src/auth';
import { VERIFIED_CLIENT_HEADER, withVerifiedClientAddress } from '../src/client-address';
import { describeError, errorResponse, rateLimit } from '../src/http';

afterEach(() => vi.restoreAllMocks());

const PII = 'asha@example.com';

describe('logging without personal data', () => {
  it('logs database errors by name and SQLSTATE only, never the query parameters', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cause = Object.assign(new Error(`duplicate key value; params: ${PII},Asha,1990-01-01`), { name: 'DatabaseError', code: '23505' });
    const err = new Error(`Failed query: insert into "user_data" params: ${PII}`, { cause });
    err.name = 'DrizzleQueryError';
    expect(describeError(err)).toBe('DrizzleQueryError <- DatabaseError code=23505');

    const app = new Hono();
    app.get('/', () => {
      throw err;
    });
    app.onError(errorResponse);
    const res = await app.request('/');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal', message: 'Internal server error' });
    expect(JSON.stringify(log.mock.calls)).not.toContain(PII);
    expect(log).toHaveBeenCalledWith('[api] unhandled error', 'DrizzleQueryError <- DatabaseError code=23505');
  });

  it("scrubs Better Auth's log lines", () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dbError = Object.assign(new Error(`Failed query params: x,Bad\u0000Name,${PII}`), { name: 'DrizzleQueryError' });
    safeAuthLog('error', `Failed to create user ${PII}`, dbError, { email: PII });
    safeAuthLog('debug', `debug ${PII}`);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toBe('[auth] Failed to create user <email> (DrizzleQueryError; Object)');
  });
});

describe('verified client address for Better Auth', () => {
  it('replaces a client-supplied address header and drops unknown addresses', async () => {
    const req = () =>
      new Request('http://x/api/auth/sign-in/email', { method: 'POST', headers: { [VERIFIED_CLIENT_HEADER]: '1.2.3.4', 'x-forwarded-for': '5.6.7.8' }, body: '{"a":1}' });
    const verified = withVerifiedClientAddress(req(), '203.0.113.9');
    expect(verified.headers.get(VERIFIED_CLIENT_HEADER)).toBe('203.0.113.9');
    expect(await verified.text()).toBe('{"a":1}');
    expect(withVerifiedClientAddress(req(), 'unknown').headers.get(VERIFIED_CLIENT_HEADER)).toBeNull();
  });
});

describe('rate limiter', () => {
  it('keeps a bounded number of keys and does constant work per request', async () => {
    let now = 0;
    let key = 0;
    const app = new Hono();
    app.use(rateLimit({ windowMs: 60_000, max: 1, maxKeys: 100, key: () => `k${key++}`, now: () => now }));
    app.get('/', (c) => c.text('ok'));
    app.onError(errorResponse);
    const started = performance.now();
    for (let i = 0; i < 2000; i++) expect((await app.request('/')).status).toBe(200);
    // The evicted oldest key starts a fresh window.
    key = 0;
    expect((await app.request('/')).status).toBe(200);
    expect(performance.now() - started).toBeLessThan(5000);
    now += 61_000;
    key = 5;
    expect((await app.request('/')).status).toBe(200);
  });

  it('charges a request its cost', async () => {
    const app = new Hono();
    app.use(rateLimit({ windowMs: 60_000, max: 10, key: () => 'one', cost: (c) => Number(c.req.query('n')) }));
    app.get('/', (c) => c.text('ok'));
    app.onError(errorResponse);
    expect((await app.request('/?n=6')).status).toBe(200);
    expect((await app.request('/?n=6')).status).toBe(429);
    expect((await app.request('/?n=4')).status).toBe(200);
  });
});
