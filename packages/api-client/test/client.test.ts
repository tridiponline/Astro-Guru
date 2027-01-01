import { describe, expect, it, vi } from 'vitest';
import { defaultAppData } from '@astro-guru/domain';
import { AccountError, createAccountClient } from '../src/index';

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('account client', () => {
  it('cookie mode sends credentials and no Authorization; the locale travels with every request', async () => {
    const fetch = vi.fn(async () => reply(200, { user: { id: 'u1', name: 'Asha', email: 'a@example.com', emailVerified: true } }));
    const client = createAccountClient({ baseUrl: 'https://api.test', auth: { kind: 'cookie' }, locale: () => 'hi', fetch });
    expect(await client.session()).toEqual({ id: 'u1', name: 'Asha', email: 'a@example.com', emailVerified: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/api/auth/get-session');
    expect(init.credentials).toBe('include');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('x-astro-locale')).toBe('hi');
  });

  it('bearer mode sends the stored token and keeps the new one from sign-in', async () => {
    let token: string | null = 'old';
    const fetch = vi.fn(async () => reply(200, { token: 'abc', user: { id: 'u1', name: 'A', email: 'a@example.com', emailVerified: true } }, { 'set-auth-token': 'new-token' }));
    const client = createAccountClient({ baseUrl: 'https://api.test', auth: { kind: 'bearer', getToken: () => token, setToken: (t) => void (token = t) }, fetch });
    await client.signIn({ email: 'a@example.com', password: 'pw' });
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer old');
    expect(init.credentials).toBeUndefined();
    expect(token).toBe('new-token');
  });

  it('maps server answers to stable error codes and never surfaces server text', async () => {
    const cases: Array<[Response, string]> = [
      [reply(401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }), 'invalid-credentials'],
      [reply(403, { code: 'EMAIL_NOT_VERIFIED', message: 'x' }), 'email-not-verified'],
      [reply(400, { code: 'PASSWORD_TOO_SHORT' }), 'weak-password'],
      [reply(400, { code: 'INVALID_NAME' }), 'invalid-name'],
      [reply(403, { error: 'reauth_required', message: 'Enter your password' }), 'reauth-required'],
      [reply(429, {}), 'rate-limited'],
      [reply(503, {}), 'unavailable'],
      [reply(418, { message: '<script>' }), 'unexpected'],
    ];
    for (const [res, code] of cases) {
      const client = createAccountClient({ baseUrl: 'https://api.test', auth: { kind: 'cookie' }, fetch: async () => res });
      const err = await client.signIn({ email: 'a@example.com', password: 'pw' }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AccountError);
      expect((err as AccountError).code).toBe(code);
      expect((err as AccountError).message).toBe(code);
    }
    const offline = createAccountClient({ baseUrl: 'https://api.test', auth: { kind: 'cookie' }, fetch: async () => Promise.reject(new TypeError('Failed to fetch')) });
    expect(((await offline.config().catch((e: unknown) => e)) as AccountError).code).toBe('network');
  });

  it('treats a malformed success as unexpected rather than trusting it', async () => {
    const client = createAccountClient({ baseUrl: 'https://api.test', auth: { kind: 'cookie' }, fetch: async () => reply(200, { user: { id: 1 } }) });
    expect(((await client.session().catch((e: unknown) => e)) as AccountError).code).toBe('unexpected');
  });

  it('returns the server copy on a sync conflict and sends If-Match', async () => {
    const doc = defaultAppData();
    const fetch = vi.fn(async () => reply(409, { error: 'conflict', message: 'changed', data: doc, revision: 4 }));
    const client = createAccountClient({ baseUrl: 'https://api.test', auth: { kind: 'cookie' }, fetch });
    expect(await client.putSyncData(doc, 3)).toEqual({ ok: false, conflict: { document: { ok: true, data: doc, extras: {}, migrated: false }, revision: 4 } });
    expect(new Headers((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers).get('if-match')).toBe('"3"');
  });

  it('signing out or deleting the account forgets the bearer token', async () => {
    let token: string | null = 't';
    const auth = { kind: 'bearer' as const, getToken: () => token, setToken: (t: string | null) => void (token = t) };
    await createAccountClient({ baseUrl: 'https://api.test', auth, fetch: async () => reply(200, { success: true }) }).signOut();
    expect(token).toBeNull();
    token = 't';
    await createAccountClient({ baseUrl: 'https://api.test', auth, fetch: async () => new Response(null, { status: 204 }) }).deleteAccount({ password: 'pw' });
    expect(token).toBeNull();
  });
});
