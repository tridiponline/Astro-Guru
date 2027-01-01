import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { bearer } from 'better-auth/plugins';
import { VERIFIED_CLIENT_HEADER } from './client-address';
import type { Database } from './db/client';
import { authSchema } from './db/schema';
import { describeError } from './http';
import { composeMail, mailLocale, noMailer, RecipientLimiter, type MailKind, type Mailer, type RecipientLimits } from './mail';

export interface AuthConfig {
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
  /** Account email (verification, reset, notices). Default: none. */
  mailer?: Mailer;
  /** Sign-in waits for a verified email. Default: on whenever email can be sent. */
  requireEmailVerification?: boolean;
  /** Where people sign in; linked from account notices. */
  appUrl?: string;
  /** Removes data kept outside the database cascade when an account is deleted. */
  onUserDeleted?: (userId: string) => Promise<void>;
  /** Deleting the account without the password needs a session younger than this. Default 10 minutes. */
  freshAgeSeconds?: number;
  /** Better Auth's per-client request limits. Default: Better Auth's (on only when NODE_ENV=production). */
  rateLimit?: boolean;
  /** Caps on account email per recipient address. */
  mailLimits?: RecipientLimits;
  /**
   * Receives mail deliveries, which never hold up the response (a slow SMTP
   * server would otherwise reveal which addresses have accounts).
   */
  background?: (task: Promise<unknown>) => void;
  /**
   * Origins a password-reset link may lead to. The reset token travels in
   * that URL, so only the web app qualifies; a custom app scheme can be
   * claimed by any app on Android. Default: `trustedOrigins` that are http(s).
   */
  resetRedirectOrigins?: string[];
}

export const MAX_NAME_LENGTH = 80;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/**
 * Account names are display text: at most 80 characters (like profile names)
 * and no control characters. Profile images are not used by the app, so none
 * are accepted (a URL here would only be a tracking or phishing vector).
 */
export function checkAccountFields(fields: { name?: unknown; image?: unknown }): { name?: string } {
  const out: { name?: string } = {};
  if (fields.name !== undefined) {
    if (typeof fields.name !== 'string') throw new APIError('BAD_REQUEST', { message: 'Name must be text', code: 'INVALID_NAME' });
    const name = fields.name.trim();
    if (name.length > MAX_NAME_LENGTH) throw new APIError('BAD_REQUEST', { message: `Name must be at most ${MAX_NAME_LENGTH} characters`, code: 'INVALID_NAME' });
    if (CONTROL.test(name)) throw new APIError('BAD_REQUEST', { message: 'Name must not contain control characters', code: 'INVALID_NAME' });
    out.name = name;
  }
  if (fields.image !== undefined && fields.image !== null && fields.image !== '') {
    throw new APIError('BAD_REQUEST', { message: 'Profile images are not supported', code: 'INVALID_IMAGE' });
  }
  return out;
}

const EMAIL = /[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+/g;

/**
 * Better Auth's log lines, without personal data: messages lose anything
 * shaped like an email address, and extra arguments (database errors whose
 * text holds the failed query's parameters: names, emails, ids) are reduced
 * to error names and SQLSTATE codes.
 */
export function safeAuthLog(level: 'debug' | 'info' | 'warn' | 'error', message: string, ...args: unknown[]): void {
  if (level === 'debug') return;
  const extra = args.map((a) => (a instanceof Error || (typeof a === 'object' && a !== null) ? describeError(a) : typeof a)).join('; ');
  const line = `[auth] ${message.replace(EMAIL, '<email>').slice(0, 200)}${extra ? ` (${extra})` : ''}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}

/**
 * Email + password accounts. Browsers use the HttpOnly session cookie;
 * the mobile app uses the bearer token returned in `set-auth-token`.
 *
 * Sign-in rate limits key on the verified client address, which app.ts puts
 * in VERIFIED_CLIENT_HEADER (see client-address.ts): X-Forwarded-For is
 * never read here, so a client cannot pick its own rate-limit bucket.
 *
 * With email verification on, sign-up answers the same way whether or not
 * the address already has an account (the owner gets a notice instead), and
 * nobody can sign in before confirming the address. A password reset signs
 * out every device. Deleting the account needs the password or a session
 * younger than `freshAgeSeconds`.
 */
export function createAuth(db: Database, cfg: AuthConfig) {
  const mailer = cfg.mailer ?? noMailer;
  const canMail = mailer.transport !== 'off';
  const requireEmailVerification = cfg.requireEmailVerification ?? canMail;
  if (requireEmailVerification && !canMail) throw new Error('Email verification needs a mail transport');
  const appUrl = cfg.appUrl ?? cfg.trustedOrigins[0] ?? cfg.baseURL;
  const limiter = new RecipientLimiter(cfg.mailLimits);
  const background = cfg.background ?? ((task: Promise<unknown>) => void task);
  // Returns at once: the response must not wait for (or depend on) delivery.
  const send = async (kind: MailKind, to: string, link: string | null, request?: Request): Promise<void> => {
    if (!limiter.allow(to)) {
      safeAuthLog('warn', `Account email (${kind}) not sent: the recipient's limit is reached`);
      return;
    }
    background(
      mailer.send(composeMail(kind, to, mailLocale(request), link)).catch((e: unknown) => safeAuthLog('error', `Account email (${kind}) failed`, e)),
    );
  };
  const resetOrigins = new Set(
    (cfg.resetRedirectOrigins ?? cfg.trustedOrigins).filter((o) => /^https?:\/\//.test(o)).map((o) => new URL(o).origin),
  );

  // Runs before Better Auth looks anything up, so a new and an existing
  // address get the same answer to the same input (audit SEC-06).
  const beforeHook = createAuthMiddleware(async (ctx) => {
    if (ctx.path === '/sign-up/email' || ctx.path === '/update-user') {
      const body = (ctx.body ?? {}) as { name?: unknown; image?: unknown };
      const checked = checkAccountFields(body);
      return { context: { body: { ...ctx.body, ...checked } } };
    }
    if (ctx.path === '/request-password-reset') {
      const to = (ctx.body as { redirectTo?: unknown } | undefined)?.redirectTo;
      if (to !== undefined && !isAllowedResetRedirect(to, resetOrigins)) {
        throw new APIError('BAD_REQUEST', { message: 'Password reset links open in the Astro Guru web app', code: 'INVALID_REDIRECT' });
      }
    }
  });

  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg', schema: authSchema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      requireEmailVerification,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      ...(canMail
        ? {
            sendResetPassword: ({ user, url }, request) => send('reset-password', user.email, url, request),
            onExistingUserSignUp: ({ user }, request) => send('existing-account', user.email, appUrl, request),
            onPasswordReset: ({ user }, request) => send('password-changed', user.email, appUrl, request),
          }
        : {}),
    },
    ...(canMail
      ? {
          emailVerification: {
            sendOnSignUp: true,
            sendOnSignIn: true,
            // Opening the link confirms the address and nothing else. Signing in
            // whoever opens it would let someone who registered another
            // person's address (with a password they know) hand that person a
            // session in an account the registrant can also use, or switch a
            // signed-in person into the registrant's account.
            autoSignInAfterVerification: false,
            expiresIn: 24 * 60 * 60,
            sendVerificationEmail: ({ user, url }, request) => send('verify-email', user.email, url, request),
          },
        }
      : {}),
    user: {
      deleteUser: {
        enabled: true,
        // Before, not after: if the cleanup fails the account stays and the
        // person can try again, instead of a deleted account with leftovers.
        beforeDelete: async (u) => {
          await cfg.onUserDeleted?.(u.id);
        },
      },
    },
    hooks: { before: beforeHook },
    session: { freshAge: cfg.freshAgeSeconds ?? 10 * 60 },
    databaseHooks: {
      user: {
        create: { before: async (u) => ({ data: { ...u, ...checkAccountFields(u), image: null } }) },
        update: { before: async (u) => ({ data: { ...u, ...checkAccountFields(u) } }) },
      },
    },
    secret: cfg.secret,
    baseURL: cfg.baseURL,
    trustedOrigins: cfg.trustedOrigins,
    // Better Auth skips its Origin checks under NODE_ENV=test unless told
    // otherwise; keeping them on means the tests see what production does.
    advanced: { ipAddress: { ipAddressHeaders: [VERIFIED_CLIENT_HEADER], ipv6Subnet: 64 }, disableOriginCheck: false },
    ...(cfg.rateLimit !== undefined ? { rateLimit: { enabled: cfg.rateLimit } } : {}),
    logger: { level: 'warn', log: safeAuthLog },
    plugins: [bearer()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** A reset redirect must be a path on the API or an allowed web origin (never a custom scheme). */
export function isAllowedResetRedirect(to: unknown, origins: ReadonlySet<string>): boolean {
  if (typeof to !== 'string') return false;
  if (to.startsWith('/') && !to.startsWith('//') && !to.startsWith('/\\')) return true;
  try {
    const u = new URL(to);
    return (u.protocol === 'https:' || u.protocol === 'http:') && origins.has(u.origin);
  } catch {
    return false;
  }
}
