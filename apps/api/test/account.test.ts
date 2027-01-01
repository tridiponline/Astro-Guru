import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Transporter } from 'nodemailer';
import { createAccountClient } from '@astro-guru/api-client';
import { defaultAppData } from '@astro-guru/domain';
import type { DatabaseHandle } from '../src/db/client';
import { companionUsage, session, user, verification } from '../src/db/schema';
import { loadEnv } from '../src/env';
import { composeMail, devMailbox, mailLocale, smtpMailer, type DevMailbox } from '../src/mail';
import { buildServer } from '../src/server-app';
import { openTestDatabases, type TestDatabases } from './support/database';

/**
 * Account flows through the real Better Auth configuration (buildServer),
 * with the development mailbox standing in for email: sign-up and
 * verification, enumeration-safe answers, password reset, re-authenticated
 * deletion, export, isolation and the cookie origin check.
 */
const API = 'http://localhost:8787';
const WEB = 'http://localhost:3000';
const PASSWORD = 'correct-horse-battery';

let dbs: TestDatabases;
let handle: DatabaseHandle;
let box: DevMailbox;
let server: ReturnType<typeof buildServer>;

const ENV = {
  NODE_ENV: 'test',
  BETTER_AUTH_SECRET: 'account-test-secret-'.padEnd(48, 'x'),
  BETTER_AUTH_URL: API,
  CORS_ORIGINS: WEB,
  COMPANION_PROVIDER: 'offline',
  COMPANION_ACCESS: 'signed-in',
  COMPANION_REQUIRE_VERIFIED_EMAIL: 'true',
  MAIL_TRANSPORT: 'dev-mailbox',
};

beforeAll(async () => {
  dbs = await openTestDatabases();
}, 60_000);
afterAll(async () => {
  await dbs.dispose();
});
beforeEach(async () => {
  handle = await dbs.fresh();
  box = devMailbox();
  server = buildServer(loadEnv(ENV), { handle, mailer: box });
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
const signUp = (email: string, password = PASSWORD, name = 'Asha', headers: Record<string, string> = {}) =>
  req('/api/auth/sign-up/email', json({ name, email, password, callbackURL: `${WEB}/account?verified=1` }, headers));
const signIn = (email: string, password = PASSWORD) => req('/api/auth/sign-in/email', json({ email, password }));
const latest = (to: string, kind: string) => box.list(to).find((m) => m.kind === kind);

async function verifiedUser(email = 'asha@example.com') {
  expect((await signUp(email)).status).toBe(200);
  const link = latest(email, 'verify-email')?.link;
  expect(link).toBeTruthy();
  const verified = await req(link!);
  expect(verified.status).toBe(302);
  const res = await signIn(email);
  expect(res.status).toBe(200);
  const token = res.headers.get('set-auth-token')!;
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  const id = ((await res.json()) as { user: { id: string } }).user.id;
  return { id, email, bearer: { authorization: `Bearer ${token}` }, cookie };
}

describe('sign-up and email verification', () => {
  it('sends a verification link, refuses sign-in until it is opened, then signs in', async () => {
    const res = await signUp('asha@example.com');
    expect(res.status).toBe(200);
    expect(res.headers.get('set-auth-token')).toBeNull();
    expect(await res.json()).toMatchObject({ token: null, user: { email: 'asha@example.com', emailVerified: false } });

    const mail = latest('asha@example.com', 'verify-email')!;
    expect(mail.subject).toBe('Confirm your email for Astro Guru');
    expect(mail.text).toContain(mail.link!);
    expect(mail.link).toMatch(/^http:\/\/localhost:8787\/api\/auth\/verify-email\?token=/);

    const early = await signIn('asha@example.com');
    expect(early.status).toBe(403);
    expect(await early.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });

    const open = await req(mail.link!);
    expect(open.status).toBe(302);
    expect(open.headers.get('location')).toBe(`${WEB}/account?verified=1`);

    const ok = await signIn('asha@example.com');
    expect(ok.status).toBe(200);
    const bearer = { authorization: `Bearer ${ok.headers.get('set-auth-token')}` };
    expect(await (await req('/v1/companion', { headers: bearer })).json()).toMatchObject({ signedIn: true, emailVerified: true, signInRequired: true });
  });

  it('answers a sign-up for an existing email exactly like a new one, and tells the owner instead (audit SEC-06)', async () => {
    const owner = await verifiedUser('asha@example.com');
    const fresh = await signUp('ravi@example.com');
    const dup = await signUp('asha@example.com', 'another-password-123', 'Someone else');
    expect(dup.status).toBe(fresh.status);
    const [a, b] = [(await fresh.json()) as { token: null; user: Record<string, unknown> }, (await dup.json()) as { token: null; user: Record<string, unknown> }];
    expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
    expect(Object.keys(b.user).sort()).toEqual(Object.keys(a.user).sort());
    expect(b).toMatchObject({ token: null, user: { email: 'asha@example.com', emailVerified: false, name: 'Someone else' } });
    expect(b.user.id).not.toBe(owner.id);

    expect(latest('asha@example.com', 'existing-account')?.text).toContain(WEB);
    // The attempt changed nothing: the old password still works, the new one does not.
    expect((await signIn('asha@example.com', 'another-password-123')).status).toBe(401);
    expect((await signIn('asha@example.com')).status).toBe(200);
  });

  it('writes email in the person’s language', async () => {
    await signUp('meera@example.com', PASSWORD, 'Meera', { 'x-astro-locale': 'hi' });
    const mail = latest('meera@example.com', 'verify-email')!;
    expect(mail.locale).toBe('hi');
    expect(mail.subject).toBe('Astro Guru के लिए अपना ईमेल पुष्ट करें');
    expect(mailLocale(new Request(API, { headers: { 'accept-language': 'hi-IN,hi;q=0.9,en;q=0.8' } }))).toBe('hi');
    expect(mailLocale(new Request(API, { headers: { 'accept-language': 'fr-FR' } }))).toBe('en');
  });

  it('bounds names and accepts no profile image (audit SEC-06)', async () => {
    const long = await signUp('a@example.com', PASSWORD, 'x'.repeat(81));
    expect(long.status).toBe(400);
    expect(await long.json()).toMatchObject({ code: 'INVALID_NAME' });
    expect((await signUp('b@example.com', PASSWORD, 'Bell\u0007')).status).toBe(400);
    const image = await req('/api/auth/sign-up/email', json({ name: 'C', email: 'c@example.com', password: PASSWORD, image: 'https://tracker.example/p.png' }));
    expect(image.status).toBe(400);
    expect(await image.json()).toMatchObject({ code: 'INVALID_IMAGE' });

    expect((await signUp('d@example.com', PASSWORD, '  Devi  ')).status).toBe(200);
    const [row] = await handle.db.select().from(user).where(eq(user.email, 'd@example.com'));
    expect(row?.name).toBe('Devi');
    expect(row?.image).toBeNull();
  });
});

describe('password reset', () => {
  it('mails a one-hour link, signs every device out after the reset, and says the same for unknown emails', async () => {
    const asha = await verifiedUser();
    const ask = (email: string) => req('/api/auth/request-password-reset', json({ email, redirectTo: `${WEB}/reset-password` }));

    const unknown = await ask('nobody@example.com');
    const known = await ask('asha@example.com');
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual(await known.json());
    expect(box.list('nobody@example.com')).toHaveLength(0);

    const mail = latest('asha@example.com', 'reset-password')!;
    expect(mail.text).toContain('one hour');
    const open = await req(mail.link!);
    expect(open.status).toBe(302);
    const location = new URL(open.headers.get('location')!);
    expect(`${location.origin}${location.pathname}`).toBe(`${WEB}/reset-password`);
    const token = location.searchParams.get('token')!;
    expect(token).toBeTruthy();

    const reset = await req('/api/auth/reset-password', json({ token, newPassword: 'a-brand-new-passphrase' }));
    expect(reset.status).toBe(200);
    expect((await req('/v1/me/data', { headers: asha.bearer })).status).toBe(401);
    expect((await signIn('asha@example.com')).status).toBe(401);
    expect((await signIn('asha@example.com', 'a-brand-new-passphrase')).status).toBe(200);
    expect(latest('asha@example.com', 'password-changed')).toBeTruthy();
    // The token works once.
    expect((await req('/api/auth/reset-password', json({ token, newPassword: 'yet-another-passphrase' }))).status).toBe(400);
  });
});

describe('account deletion (audit SEC-12)', () => {
  const age = (userId: string) => handle.db.update(session).set({ createdAt: new Date(Date.now() - 60 * 60_000) }).where(eq(session.userId, userId));
  const del = (headers: Record<string, string>, body?: unknown) =>
    req('/v1/me', { method: 'DELETE', headers: { origin: WEB, ...headers, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });

  it('needs the password once the session is older than ten minutes', async () => {
    const asha = await verifiedUser();
    await age(asha.id);
    const none = await del(asha.bearer);
    expect(none.status).toBe(403);
    expect(await none.json()).toMatchObject({ error: 'reauth_required', message: 'Enter your password to delete the account' });
    const wrong = await del(asha.bearer, { password: 'not-the-password' });
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toMatchObject({ error: 'reauth_required', message: 'The password is not correct' });
    expect((await req('/v1/me/data', { headers: asha.bearer })).status).toBe(404); // still there
  });

  it('with the password removes the account, its data, sessions, usage rows and outstanding tokens', async () => {
    const asha = await verifiedUser();
    const ravi = await verifiedUser('ravi@example.com');
    await req('/v1/me/data', { method: 'PUT', headers: { 'content-type': 'application/json', ...asha.bearer }, body: JSON.stringify(defaultAppData()) });
    await handle.db.insert(companionUsage).values({ subject: `user:${asha.id}`, period: '2026-12', requests: 3 });
    await req('/api/auth/request-password-reset', json({ email: 'asha@example.com', redirectTo: `${WEB}/reset-password` }));
    expect((await handle.db.select().from(verification).where(eq(verification.value, asha.id))).length).toBeGreaterThan(0);
    await age(asha.id);

    const res = await del(asha.bearer, { password: PASSWORD });
    expect(res.status).toBe(204);
    expect(await handle.db.select().from(user).where(eq(user.id, asha.id))).toHaveLength(0);
    expect(await handle.db.select().from(session).where(eq(session.userId, asha.id))).toHaveLength(0);
    expect(await handle.db.select().from(companionUsage).where(eq(companionUsage.subject, `user:${asha.id}`))).toHaveLength(0);
    expect(await handle.db.select().from(verification).where(eq(verification.value, asha.id))).toHaveLength(0);
    expect((await req('/v1/me/data', { headers: asha.bearer })).status).toBe(401);
    expect((await signIn('asha@example.com')).status).toBe(401);
    // Someone else's account is untouched.
    expect((await req('/v1/me/data', { headers: ravi.bearer })).status).toBe(404);
  });

  it('a fresh session may delete without retyping the password, and the cookie is expired', async () => {
    const asha = await verifiedUser();
    const res = await del({ cookie: asha.cookie });
    expect(res.status).toBe(204);
    expect(res.headers.getSetCookie().some((c) => /session_token=;/.test(c) || /Max-Age=0/i.test(c))).toBe(true);
  });
});

describe('export and isolation', () => {
  it('exports what the server holds about the account, without credentials, and only one’s own', async () => {
    const asha = await verifiedUser();
    const ravi = await verifiedUser('ravi@example.com');
    const doc = defaultAppData();
    await req('/v1/me/data', { method: 'PUT', headers: { 'content-type': 'application/json', ...asha.bearer }, body: JSON.stringify(doc) });

    const res = await req('/v1/me/export', { headers: asha.bearer });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    const body = JSON.parse(text) as Record<string, unknown>;
    expect(body).toMatchObject({ account: { email: 'asha@example.com', emailVerified: true }, syncedData: { revision: 1, data: doc }, companionUsage: [] });
    expect((body.sessions as unknown[]).length).toBeGreaterThan(0);
    expect(text).not.toContain(asha.bearer.authorization.slice(7));
    expect(text).not.toMatch(/"(token|password|accessToken|refreshToken|idToken)"/);
    expect(text).not.toContain('ravi@example.com');

    const theirs = (await (await req('/v1/me/export', { headers: ravi.bearer })).json()) as { account: { email: string }; syncedData: unknown };
    expect(theirs).toMatchObject({ account: { email: 'ravi@example.com' }, syncedData: null });
  });
});

describe('cookie origin check (audit SEC-12)', () => {
  it('refuses cookie-authenticated writes from other sites; bearer and same-app requests pass', async () => {
    const asha = await verifiedUser();
    const put = (headers: Record<string, string>) =>
      req('/v1/me/data', { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(defaultAppData()) });

    expect((await put({ cookie: asha.cookie, origin: 'https://evil.example' })).status).toBe(403);
    expect((await put({ cookie: asha.cookie, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await req('/v1/me', { method: 'DELETE', headers: { cookie: asha.cookie, origin: 'https://evil.example' } })).status).toBe(403);
    const ask = await req('/v1/companion', { method: 'POST', headers: { cookie: asha.cookie, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
    expect(ask.status).toBe(403);

    expect((await put({ cookie: asha.cookie, origin: WEB })).status).toBe(200);
    // Bearer tokens are not sent automatically by browsers, so they need no origin.
    expect((await req('/v1/me/data', { headers: asha.bearer })).status).toBe(200);
    expect((await put({ ...asha.bearer, origin: 'https://elsewhere.example', 'if-match': '1' })).status).toBe(200);
  });
});

describe('development mailbox and account config', () => {
  it('is labelled, shows only what was “sent”, and the config tells the apps how sign-up works', async () => {
    await signUp('asha@example.com');
    const res = await req('/v1/dev/mailbox?to=asha@example.com');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { notice: string; messages: Array<{ kind: string }> };
    expect(body.notice).toMatch(/^Development mailbox: these messages were never sent/);
    expect(body.messages.map((m) => m.kind)).toEqual(['verify-email']);
    expect(await (await req('/v1/account/config')).json()).toEqual({
      emailVerification: true,
      mail: 'dev-mailbox',
      devMailbox: true,
      password: { min: 10, max: 128 },
      nameMaxLength: 80,
    });
  });

  it('is not mounted without the dev transport', async () => {
    const off = buildServer(loadEnv({ ...ENV, MAIL_TRANSPORT: 'off' }), { handle });
    expect((await off.app.request(`${API}/v1/dev/mailbox`)).status).toBe(404);
    expect(await (await off.app.request(`${API}/v1/account/config`)).json()).toMatchObject({ emailVerification: false, mail: 'off', devMailbox: false });
  });
});

describe('privacy of account email', () => {
  it('never logs addresses, links or tokens', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await signUp('asha@example.com');
    await signUp('asha@example.com', 'another-password-123');
    await req('/api/auth/request-password-reset', json({ email: 'asha@example.com', redirectTo: `${WEB}/reset-password` }));
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    spies.forEach((s) => s.mockRestore());
    expect(logged).not.toContain('asha@example.com');
    for (const m of box.list()) if (m.link) expect(logged).not.toContain(new URL(m.link).searchParams.get('token') ?? m.link);
  });

  it('SMTP sends the composed message from the configured sender', async () => {
    const sendMail = vi.fn(async () => ({}));
    const mailer = smtpMailer({ url: 'smtp://unused', from: 'Astro Guru <no-reply@example.org>', transporter: { sendMail } as unknown as Transporter });
    await mailer.send(composeMail('reset-password', 'asha@example.com', 'hi', 'https://api.example.org/reset?token=t'));
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Astro Guru <no-reply@example.org>',
        to: 'asha@example.com',
        subject: 'अपना Astro Guru पासवर्ड बदलें',
        text: expect.stringContaining('https://api.example.org/reset?token=t'),
        headers: { 'Content-Language': 'hi' },
      }),
    );
  });
});

describe('shared account client against the real server (audit ARCH-08)', () => {
  it('runs the native app’s whole journey with a bearer token', async () => {
    let token: string | null = null;
    const client = createAccountClient({
      baseUrl: API,
      auth: { kind: 'bearer', getToken: () => token, setToken: (t) => void (token = t) },
      locale: () => 'en',
      fetch: (input, init) => Promise.resolve(server.app.request(String(input), init)),
    });
    expect(await client.config()).toMatchObject({ emailVerification: true, devMailbox: true });
    expect(await client.signUp({ name: 'Asha', email: 'asha@example.com', password: PASSWORD, callbackURL: 'astroguru://account' })).toMatchObject({ signedIn: false });
    // Signing in before confirming sends a fresh link to the app's callback.
    const early = await client.signIn({ email: 'asha@example.com', password: PASSWORD, callbackURL: 'astroguru://account' }).catch((e: unknown) => e);
    expect((early as { code: string }).code).toBe('email-not-verified');
    expect((await client.devMailbox('asha@example.com')).messages.filter((m) => m.kind === 'verify-email')).toHaveLength(2);

    const mail = (await client.devMailbox('asha@example.com')).messages.find((m) => m.kind === 'verify-email')!;
    const open = await req(mail.link!);
    expect(open.headers.get('location')).toBe('astroguru://account');

    expect(await client.signIn({ email: 'asha@example.com', password: PASSWORD })).toMatchObject({ email: 'asha@example.com', emailVerified: true });
    expect(token).toBeTruthy();
    expect(await client.session()).toMatchObject({ email: 'asha@example.com' });

    expect(await client.getSyncData()).toBeNull();
    const doc = defaultAppData();
    expect(await client.putSyncData(doc, null)).toEqual({ ok: true, revision: 1 });
    expect(await client.putSyncData(doc, null)).toMatchObject({ ok: false, conflict: { revision: 1 } });
    expect(JSON.parse(await client.exportData())).toMatchObject({ account: { email: 'asha@example.com' } });

    await client.signOut();
    expect(token).toBeNull();
    expect(await client.session()).toBeNull();
    expect(((await client.getSyncData().catch((e: unknown) => e)) as { code: string }).code).toBe('signed-out');

    await client.signIn({ email: 'asha@example.com', password: PASSWORD });
    await client.deleteAccount({ password: PASSWORD });
    expect(token).toBeNull();
    expect(((await client.signIn({ email: 'asha@example.com', password: PASSWORD }).catch((e: unknown) => e)) as { code: string }).code).toBe('invalid-credentials');
  });
});

describe('password change and other devices (shared client)', () => {
  const clientFor = () => {
    const state = { token: null as string | null };
    const client = createAccountClient({
      baseUrl: API,
      auth: { kind: 'bearer', getToken: () => state.token, setToken: (t) => void (state.token = t) },
      fetch: (input, init) => Promise.resolve(server.app.request(String(input), init)),
    });
    return { client, state };
  };

  it('signs out every other device and keeps this one', async () => {
    await verifiedUser('devices@example.com');
    const phone = clientFor();
    const laptop = clientFor();
    await phone.client.signIn({ email: 'devices@example.com', password: PASSWORD });
    await laptop.client.signIn({ email: 'devices@example.com', password: PASSWORD });
    expect(await laptop.client.session()).toMatchObject({ email: 'devices@example.com' });

    await phone.client.signOutOtherDevices();
    expect(await phone.client.session()).toMatchObject({ email: 'devices@example.com' });
    expect(await laptop.client.session()).toBeNull();
  });

  it('changes the password only with the current one, signs other devices out and keeps this one', async () => {
    await verifiedUser('change@example.com');
    const phone = clientFor();
    const laptop = clientFor();
    await phone.client.signIn({ email: 'change@example.com', password: PASSWORD });
    await laptop.client.signIn({ email: 'change@example.com', password: PASSWORD });

    const wrong = await phone.client.changePassword({ currentPassword: 'not-the-password', newPassword: 'a-new-long-password' }).catch((e: unknown) => e);
    expect((wrong as { code: string }).code).toBe('invalid-credentials');
    const short = await phone.client.changePassword({ currentPassword: PASSWORD, newPassword: 'short' }).catch((e: unknown) => e);
    expect((short as { code: string }).code).toBe('weak-password');
    expect(await laptop.client.session()).toMatchObject({ email: 'change@example.com' });

    await phone.client.changePassword({ currentPassword: PASSWORD, newPassword: 'a-new-long-password' });
    expect(await phone.client.session()).toMatchObject({ email: 'change@example.com' });
    expect(await laptop.client.session()).toBeNull();
    const old = await laptop.client.signIn({ email: 'change@example.com', password: PASSWORD }).catch((e: unknown) => e);
    expect((old as { code: string }).code).toBe('invalid-credentials');
    expect(await laptop.client.signIn({ email: 'change@example.com', password: 'a-new-long-password' })).toMatchObject({ email: 'change@example.com' });
  });
});
