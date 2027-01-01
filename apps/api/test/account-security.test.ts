import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import type { Transporter } from 'nodemailer';
import { redactPath } from '../src/app';
import { createAuth, isAllowedResetRedirect } from '../src/auth';
import { databaseReportStore } from '../src/companion/reports';
import { openPglite, type DatabaseHandle } from '../src/db/client';
import { user } from '../src/db/schema';
import { loadEnv } from '../src/env';
import { devMailbox, RecipientLimiter, smtpMailer, type DevMailbox } from '../src/mail';
import { companionKeys } from '../src/routes/companion';
import { buildServer, type ServerDeps } from '../src/server-app';

/**
 * Regression tests for the independent security review of the account server
 * (commit 3cb4184). Each test reproduces one finding's attack and checks that
 * it now fails.
 */
const API = 'http://localhost:8787';
const WEB = 'http://localhost:3000';
const PASSWORD = 'correct-horse-battery';

let template: PGlite;
let handle: DatabaseHandle;
let box: DevMailbox;
let server: ReturnType<typeof buildServer>;

const ENV = {
  NODE_ENV: 'test',
  BETTER_AUTH_SECRET: 'security-test-secret-'.padEnd(48, 'x'),
  BETTER_AUTH_URL: API,
  CORS_ORIGINS: WEB,
  COMPANION_PROVIDER: 'offline',
  MAIL_TRANSPORT: 'dev-mailbox',
};
const NO_MAIL_CAP = { perHour: 1000, perDay: 1000 };

function start(deps: Partial<ServerDeps> = {}) {
  box = devMailbox();
  server = buildServer(loadEnv(ENV), { handle, mailer: box, mailLimits: NO_MAIL_CAP, ...deps });
}

beforeAll(async () => {
  template = new PGlite();
  await openPglite(undefined, template);
}, 60_000);
afterAll(async () => {
  await template.close();
});
beforeEach(async () => {
  handle = await openPglite(undefined, (await template.clone()) as PGlite);
  start();
});
afterEach(async () => {
  await handle.close();
});

const req = (path: string, init: RequestInit = {}) => server.app.request(path.startsWith('http') ? path : `${API}${path}`, init);
const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: WEB, ...headers },
  body: JSON.stringify(body),
});
const signUp = (email: string, password = PASSWORD, name = 'Asha') =>
  req('/api/auth/sign-up/email', json({ name, email, password, callbackURL: `${WEB}/account?verified=1` }));
const signIn = (email: string, password = PASSWORD) => req('/api/auth/sign-in/email', json({ email, password }));
const latest = (to: string, kind: string) => box.list(to).find((m) => m.kind === kind);
const hasSession = (res: Response) => /session_token=[^;]+/.test(res.headers.get('set-cookie') ?? '') || res.headers.get('set-auth-token') !== null;

async function verifiedUser(email: string, password = PASSWORD) {
  expect((await signUp(email, password)).status).toBe(200);
  expect((await req(latest(email, 'verify-email')!.link!)).status).toBe(302);
  const res = await signIn(email, password);
  expect(res.status).toBe(200);
  const id = ((await res.json()) as { user: { id: string } }).user.id;
  return { id, bearer: { authorization: `Bearer ${res.headers.get('set-auth-token')}` }, cookie: res.headers.get('set-cookie')!.split(';')[0]! };
}

async function resetPassword(email: string, newPassword: string) {
  expect((await req('/api/auth/request-password-reset', json({ email, redirectTo: `${WEB}/reset-password` }))).status).toBe(200);
  const open = await req(latest(email, 'reset-password')!.link!);
  const token = new URL(open.headers.get('location')!).searchParams.get('token')!;
  expect((await req('/api/auth/reset-password', json({ token, newPassword }))).status).toBe(200);
}

describe('finding 1: reset tokens in the request log', () => {
  it('redacts the token Better Auth puts in the path', () => {
    expect(redactPath('/api/auth/reset-password/idxYv5v7cOA0R2nfHLsru7r1')).toBe('/api/auth/reset-password/:token');
    expect(redactPath('/api/auth/reset-password/short')).toBe('/api/auth/reset-password/:token');
    expect(redactPath('/v1/panchang/day')).toBe('/v1/panchang/day');
    // Any long opaque segment is dropped too (ids are not needed in the access log).
    expect(redactPath('/v1/admin/companion/reports/0f8fad5b-d9cb-469f-a165-70867728950e')).toBe('/v1/admin/companion/reports/:token');
  });

  it('opening the emailed link outside tests logs no token', async () => {
    await verifiedUser('asha@example.com');
    expect((await req('/api/auth/request-password-reset', json({ email: 'asha@example.com', redirectTo: `${WEB}/reset-password` }))).status).toBe(200);
    const link = latest('asha@example.com', 'reset-password')!.link!;
    const token = new URL(link).pathname.split('/').pop()!;
    expect(token.length).toBeGreaterThan(10);
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'info').mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development'; // the request log is silent under 'test'
    try {
      expect((await req(link)).status).toBe(302);
    } finally {
      process.env.NODE_ENV = previous;
      spy.mockRestore();
    }
    expect(lines.some((l) => l.includes('GET /api/auth/reset-password/:token 302'))).toBe(true);
    expect(lines.join('\n')).not.toContain(token);
  });
});

describe('finding 2: the verification link signs nobody in', () => {
  it('pre-registration by someone else cannot hand the owner a shared account', async () => {
    // Mallory registers Asha's address with a password Mallory knows.
    expect((await signUp('asha@example.com', 'mallorys-password-1')).status).toBe(200);
    // Asha signs up later: same generic answer; the account is not replaced.
    expect((await signUp('asha@example.com', 'ashas-own-password')).status).toBe(200);
    // Asha opens the confirmation link in her inbox: confirmed, but no session for anyone.
    const open = await req(latest('asha@example.com', 'verify-email')!.link!);
    expect(open.status).toBe(302);
    expect(hasSession(open)).toBe(false);
    // Asha's password is not the account's. The owner notice tells her to reset, which
    // replaces Mallory's password and signs Mallory out everywhere.
    expect((await signIn('asha@example.com', 'ashas-own-password')).status).toBe(401);
    const mallory = await signIn('asha@example.com', 'mallorys-password-1');
    expect(mallory.status).toBe(200);
    const malloryBearer = { authorization: `Bearer ${mallory.headers.get('set-auth-token')}` };
    expect(latest('asha@example.com', 'existing-account')!.text).toMatch(/reset your password/i);
    await resetPassword('asha@example.com', 'ashas-new-passphrase');
    expect((await req('/v1/me/data', { headers: malloryBearer })).status).toBe(401);
    expect((await signIn('asha@example.com', 'mallorys-password-1')).status).toBe(401);
    expect((await signIn('asha@example.com', 'ashas-new-passphrase')).status).toBe(200);
  });

  it('a signed-in person who opens someone else’s link stays in their own account (no login CSRF)', async () => {
    const asha = await verifiedUser('asha@example.com');
    expect((await signUp('mallory@example.com')).status).toBe(200);
    const open = await req(latest('mallory@example.com', 'verify-email')!.link!, { headers: { cookie: asha.cookie } });
    expect(open.status).toBe(302);
    expect(hasSession(open)).toBe(false);
    const session = await req('/api/auth/get-session', { headers: { cookie: asha.cookie } });
    expect(((await session.json()) as { user: { email: string } }).user.email).toBe('asha@example.com');
  });
});

describe('finding 3: the development mailbox', () => {
  it('answers only this machine', async () => {
    await signUp('asha@example.com');
    const from = async (peer: string) => {
      start({ peerAddress: () => peer });
      await signUp('asha@example.com');
      return req('/v1/dev/mailbox');
    };
    expect((await from('127.0.0.1')).status).toBe(200);
    expect((await from('::1')).status).toBe(200);
    expect((await from('192.168.1.40')).status).toBe(404);
    const remote = await from('203.0.113.7');
    expect(remote.status).toBe(404);
    expect(await remote.text()).not.toContain('verify-email');
  });
});

describe('finding 4: sign-up answers do not reveal registered addresses', () => {
  it('invalid names and images are refused the same way for new and existing addresses', async () => {
    await verifiedUser('asha@example.com');
    const bad = [{ name: 'x'.repeat(81) }, { name: 'Asha', image: 'https://tracker.example/p.png' }, { name: 'A\u0007sha' }];
    for (const [i, extra] of bad.entries()) {
      const fresh = await req('/api/auth/sign-up/email', json({ email: `new${i}@example.com`, password: PASSWORD, ...extra }));
      const existing = await req('/api/auth/sign-up/email', json({ email: 'asha@example.com', password: PASSWORD, ...extra }));
      expect(fresh.status).toBe(400);
      expect(existing.status).toBe(400);
      expect(await existing.json()).toEqual(await fresh.json());
    }
  });

  it('names are trimmed before the lookup, so both answers carry the same name', async () => {
    await verifiedUser('asha@example.com');
    const fresh = await signUp('ravi@example.com', PASSWORD, '  Pad  ');
    const existing = await signUp('asha@example.com', PASSWORD, '  Pad  ');
    expect(((await fresh.json()) as { user: { name: string } }).user.name).toBe('Pad');
    expect(((await existing.json()) as { user: { name: string } }).user.name).toBe('Pad');
  });
});

describe('finding 5: response times', () => {
  it('a slow mail server does not slow down the answer for a registered address', async () => {
    const sendMail = vi.fn(() => new Promise((r) => setTimeout(r, 1500)));
    start({ mailer: smtpMailer({ url: 'smtp://mail.invalid', from: 'Astro Guru <no-reply@example.org>', transporter: { sendMail } as unknown as Transporter }) });
    expect((await signUp('asha@example.com')).status).toBe(200);
    await server.settled();
    sendMail.mockClear();
    const t0 = Date.now();
    const res = await req('/api/auth/request-password-reset', json({ email: 'asha@example.com', redirectTo: `${WEB}/reset-password` }));
    const took = Date.now() - t0;
    expect(res.status).toBe(200);
    expect(took).toBeLessThan(1000); // the mail itself takes 1.5 s
    expect(sendMail).toHaveBeenCalledTimes(1);
    await server.settled();
  });

  it('with a response floor, known and unknown addresses take at least the floor', async () => {
    start({ authResponseFloorMs: 250 });
    await verifiedUser('asha@example.com');
    for (const email of ['asha@example.com', 'nobody@example.com']) {
      const t0 = Date.now();
      expect((await req('/api/auth/request-password-reset', json({ email, redirectTo: `${WEB}/reset-password` }))).status).toBe(200);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(245);
    }
  });
});

describe('finding 6: reset links never go to a custom app scheme', () => {
  it('refuses redirects other than the web app', async () => {
    await verifiedUser('asha@example.com');
    for (const redirectTo of ['astroguru://x/reset', 'astroguru://reset-password', 'https://evil.example/reset', '//evil.example/reset', 'javascript:alert(1)']) {
      const res = await req('/api/auth/request-password-reset', json({ email: 'asha@example.com', redirectTo }));
      expect(res.status, redirectTo).toBeGreaterThanOrEqual(400);
    }
    expect(latest('asha@example.com', 'reset-password')).toBeUndefined();
    expect((await req('/api/auth/request-password-reset', json({ email: 'asha@example.com', redirectTo: `${WEB}/reset-password` }))).status).toBe(200);
    expect(latest('asha@example.com', 'reset-password')).toBeTruthy();
  });

  it('the redirect rule itself', () => {
    const origins = new Set([WEB]);
    expect(isAllowedResetRedirect(`${WEB}/reset-password`, origins)).toBe(true);
    expect(isAllowedResetRedirect('/reset-password', origins)).toBe(true);
    expect(isAllowedResetRedirect('//evil.example', origins)).toBe(false);
    expect(isAllowedResetRedirect('/\\evil.example', origins)).toBe(false);
    expect(isAllowedResetRedirect('astroguru://reset', origins)).toBe(false);
    expect(isAllowedResetRedirect(42, origins)).toBe(false);
  });
});

describe('finding 7: account cleanup failure', () => {
  it('aborts the deletion instead of leaving a deleted account with leftovers', async () => {
    const mailbox = devMailbox();
    const auth = createAuth(handle.db, {
      secret: ENV.BETTER_AUTH_SECRET,
      baseURL: API,
      trustedOrigins: [WEB],
      mailer: mailbox,
      requireEmailVerification: false,
      onUserDeleted: async () => {
        throw new Error('cleanup failed');
      },
    });
    const call = (path: string, body: unknown, headers: Record<string, string> = {}) =>
      auth.handler(new Request(`${API}/api/auth${path}`, json(body, headers)));
    expect((await call('/sign-up/email', { name: 'Asha', email: 'asha@example.com', password: PASSWORD })).status).toBe(200);
    const signedIn = await call('/sign-in/email', { email: 'asha@example.com', password: PASSWORD });
    const cookie = signedIn.headers.get('set-cookie')!.split(';')[0]!;
    const res = await call('/delete-user', { password: PASSWORD }, { cookie });
    expect(res.ok).toBe(false);
    expect(await handle.db.select().from(user).where(eq(user.email, 'asha@example.com'))).toHaveLength(1);
  });
});

describe('finding 8: export', () => {
  it('includes the replies the person reported', async () => {
    const asha = await verifiedUser('asha@example.com');
    const ref = companionKeys(ENV.BETTER_AUTH_SECRET).ref(`user:${asha.id}`);
    await databaseReportStore(handle.db).add(
      ref,
      { reason: 'inaccurate', note: 'Wrong date', question: 'When is Ekadashi?', reply: 'Tomorrow.', signature: 'sig', model: 'offline', locale: 'en' },
      new Date('2026-12-30T10:00:00Z'),
    );
    const res = await req('/v1/me/export', { headers: asha.bearer });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { companionReports: Array<Record<string, unknown>> };
    expect(body.companionReports).toEqual([
      expect.objectContaining({ reason: 'inaccurate', note: 'Wrong date', question: 'When is Ekadashi?', reply: 'Tomorrow.', createdAt: '2026-12-30T10:00:00.000Z' }),
    ]);
    expect(JSON.stringify(body)).not.toContain(ref); // the internal subject key is not exported
  });
});

describe('finding 10: account email per recipient', () => {
  it('caps how many messages one address receives, silently', async () => {
    start({ mailLimits: { perHour: 2, perDay: 10 } });
    expect((await signUp('asha@example.com')).status).toBe(200); // 1: verification
    for (let i = 0; i < 4; i++) {
      expect((await req('/api/auth/request-password-reset', json({ email: 'asha@example.com', redirectTo: `${WEB}/reset-password` }))).status).toBe(200);
    }
    expect(box.list('asha@example.com')).toHaveLength(2);
  });

  it('the limiter counts per address, per hour and per day', () => {
    const l = new RecipientLimiter({ perHour: 2, perDay: 3 });
    const t = Date.parse('2026-12-31T00:00:00Z');
    expect([l.allow('A@x.org', t), l.allow('a@x.org', t + 1), l.allow('a@x.org', t + 2)]).toEqual([true, true, false]);
    expect(l.allow('b@x.org', t + 3)).toBe(true);
    expect(l.allow('a@x.org', t + 3_600_001)).toBe(true); // a new hour
    expect(l.allow('a@x.org', t + 7_200_002)).toBe(false); // but the day's 3 are used
    expect(l.allow('a@x.org', t + 86_400_001)).toBe(true);
  });
});
