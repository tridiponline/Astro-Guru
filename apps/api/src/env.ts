import { randomBytes } from 'node:crypto';
import { z } from 'zod';

/** `1`/`true`/`yes` or `0`/`false`/`no`; undefined when unset. */
const flag = z
  .enum(['1', '0', 'true', 'false', 'yes', 'no'])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === '1' || v === 'true' || v === 'yes'));

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  /** Postgres URL in production; PGlite (local files) when unset outside production. */
  DATABASE_URL: z.string().url().optional(),
  PGLITE_DIR: z.string().default('.data/pglite'),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET must be at least 32 characters').optional(),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:8787'),
  /** Comma-separated browser origins allowed to call the API. */
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  /**
   * AI companion backend: `anthropic` (Claude; credentials from ANTHROPIC_API_KEY
   * or an `ant auth login` profile), `offline` (canned replies from the app
   * data, for development) or `off`. Default: `off` in production, else `offline`.
   */
  COMPANION_PROVIDER: z.enum(['off', 'offline', 'anthropic']).optional(),
  /** Claude model id; the provider's default when unset. */
  COMPANION_MODEL: z.string().trim().min(1).optional(),
  COMPANION_EFFORT: z.enum(['low', 'medium', 'high']).default('medium'),
  /** `signed-in` (default in production) or `open`. */
  COMPANION_ACCESS: z.enum(['open', 'signed-in']).optional(),
  COMPANION_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(6),
  COMPANION_PER_DAY: z.coerce.number().int().min(1).max(100_000).default(60),
  /** Emergency stop that the admin endpoint cannot override: `1` or `true`. */
  COMPANION_DISABLED: flag,
  /** Spending caps for everyone together, in US dollars per UTC day / month. 0 pauses the companion. */
  COMPANION_DAILY_USD: z.coerce.number().min(0).max(100_000).default(5),
  COMPANION_MONTHLY_USD: z.coerce.number().min(0).max(1_000_000).default(50),
  /** Per-person budgets in tokens (input + cache writes + output) per UTC day / month. */
  COMPANION_USER_DAILY_TOKENS: z.coerce.number().int().min(1).default(100_000),
  COMPANION_USER_MONTHLY_TOKENS: z.coerce.number().int().min(1).default(1_000_000),
  COMPANION_MAX_CONCURRENT: z.coerce.number().int().min(1).max(1000).default(4),
  COMPANION_MAX_CONCURRENT_PER_USER: z.coerce.number().int().min(1).max(10).default(1),
  /** Output allowance per reply (thinking + text). */
  COMPANION_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1024).max(64_000).default(6000),
  COMPANION_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(600_000).default(120_000),
  /** Signed-in users must verify their email before using the companion. Default: on in production. */
  COMPANION_REQUIRE_VERIFIED_EMAIL: flag,
  /**
   * Addresses or CIDR ranges of the operator's reverse proxies. X-Forwarded-For
   * is believed only from these; empty means the TCP peer is the client.
   */
  TRUSTED_PROXIES: z.string().default(''),
  /** Enables /v1/admin (usage and the companion switch) with `Authorization: Bearer <token>`. */
  ADMIN_TOKEN: z.string().min(32, 'ADMIN_TOKEN must be at least 32 characters').optional(),
  /**
   * Account email: `smtp` (required in production), `dev-mailbox` (development
   * only: kept in memory and shown at /v1/dev/mailbox to this machine only,
   * never sent) or `off`. Default: `smtp` in production, else `dev-mailbox`.
   */
  MAIL_TRANSPORT: z.enum(['smtp', 'dev-mailbox', 'off']).optional(),
  /** smtp(s)://user:password@host:port */
  SMTP_URL: z.string().url().optional(),
  /** Sender, e.g. "Astro Guru <no-reply@example.com>". */
  MAIL_FROM: z.string().trim().min(3).optional(),
  /** Sign-in waits for a verified email. Default: on when email can be sent; always on in production. */
  AUTH_REQUIRE_EMAIL_VERIFICATION: flag,
  /** The web app's URL, linked from account notices. Default: the first CORS origin. */
  APP_URL: z.string().url().optional(),
  /** The mobile app's URL scheme, trusted for verification and reset redirects. */
  APP_SCHEME: z.string().regex(/^[a-z][a-z0-9+.-]*$/).default('astroguru'),
});

const isLocalOrigin = (origin: string) => {
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');
  } catch {
    return true;
  }
};

/**
 * Loopback or a private network (RFC 1918, link-local, mDNS `.local`): where a
 * development server runs, including one a phone on the same Wi-Fi can reach.
 * Anything else is a public address, and the API then runs with production
 * rules whatever NODE_ENV says (audit of the account server, finding 3).
 */
export function isDevelopmentHost(url: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return false;
  }
  if (isLocalOrigin(url) || hostname.endsWith('.local')) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(hostname);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

export type Env = Omit<
  z.infer<typeof EnvSchema>,
  'COMPANION_PROVIDER' | 'COMPANION_ACCESS' | 'COMPANION_DISABLED' | 'COMPANION_REQUIRE_VERIFIED_EMAIL' | 'MAIL_TRANSPORT' | 'AUTH_REQUIRE_EMAIL_VERIFICATION' | 'APP_URL'
> & {
  MAIL_TRANSPORT: 'smtp' | 'dev-mailbox' | 'off';
  AUTH_REQUIRE_EMAIL_VERIFICATION: boolean;
  APP_URL: string;
  /**
   * Production rules apply: NODE_ENV=production, or BETTER_AUTH_URL is a
   * public address (a deployment that forgot NODE_ENV must not fall back to
   * development behaviour such as the open dev mailbox).
   */
  production: boolean;
  /** smtp:// must upgrade with STARTTLS (production); smtps:// is TLS anyway. */
  SMTP_REQUIRE_TLS: boolean;
  /** CORS origins plus the app's URL scheme: where Better Auth may redirect after verification or reset. */
  trustedOrigins: string[];
  BETTER_AUTH_SECRET: string;
  corsOrigins: string[];
  COMPANION_PROVIDER: 'off' | 'offline' | 'anthropic';
  COMPANION_ACCESS: 'open' | 'signed-in';
  COMPANION_DISABLED: boolean;
  COMPANION_REQUIRE_VERIFIED_EMAIL: boolean;
};

/**
 * Validates configuration and fails fast. Better Auth would otherwise fall
 * back to a public default secret in development, so a missing secret is an
 * error in production and replaced by a random per-process secret (with a
 * warning) in development.
 */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  // `KEY=` in a .env file means "not set", as in the example file.
  const given: Record<string, string | undefined> = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const parsed = EnvSchema.parse(given);
  const corsOrigins = parsed.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  const publicUrl = !isDevelopmentHost(parsed.BETTER_AUTH_URL);
  const production = parsed.NODE_ENV === 'production' || publicUrl;
  const why = parsed.NODE_ENV === 'production' ? 'in production' : 'when BETTER_AUTH_URL is a public address (production rules apply)';
  const mailTransport = parsed.MAIL_TRANSPORT ?? (production ? 'smtp' : 'dev-mailbox');
  if (production) {
    if (!parsed.BETTER_AUTH_SECRET) throw new Error(`BETTER_AUTH_SECRET is required ${why}`);
    if (!parsed.DATABASE_URL) throw new Error(`DATABASE_URL is required ${why}`);
    // Session cookies and reset links must never travel over plain HTTP, and
    // a forgotten localhost default must not become a trusted origin.
    if (!parsed.BETTER_AUTH_URL.startsWith('https://')) throw new Error(`BETTER_AUTH_URL must be an https:// URL ${why}`);
    if (given.CORS_ORIGINS === undefined || corsOrigins.length === 0) throw new Error(`CORS_ORIGINS must list the web app's origin ${why}`);
    const bad = corsOrigins.find((o) => !o.startsWith('https://') || isLocalOrigin(o));
    if (bad !== undefined) throw new Error(`CORS_ORIGINS must list https:// origins other than localhost ${why}`);
    if (parsed.APP_URL !== undefined && !parsed.APP_URL.startsWith('https://')) throw new Error(`APP_URL must be an https:// URL ${why}`);
    if (mailTransport !== 'smtp') {
      throw new Error(`MAIL_TRANSPORT=smtp is required ${why}: people must be able to verify their email and reset passwords, and the development mailbox must never be reachable`);
    }
    if (parsed.AUTH_REQUIRE_EMAIL_VERIFICATION === false) throw new Error(`AUTH_REQUIRE_EMAIL_VERIFICATION cannot be turned off ${why}`);
  }
  if (mailTransport === 'smtp' && (!parsed.SMTP_URL || !parsed.MAIL_FROM)) throw new Error('MAIL_TRANSPORT=smtp needs SMTP_URL and MAIL_FROM');
  const requireEmailVerification = parsed.AUTH_REQUIRE_EMAIL_VERIFICATION ?? mailTransport !== 'off';
  if (requireEmailVerification && mailTransport === 'off') throw new Error('AUTH_REQUIRE_EMAIL_VERIFICATION needs a MAIL_TRANSPORT');
  let secret = parsed.BETTER_AUTH_SECRET;
  if (!secret) {
    secret = randomBytes(32).toString('hex');
    console.warn('[api] BETTER_AUTH_SECRET not set: using a random secret; sessions end when the server restarts.');
  }
  const companionProvider = parsed.COMPANION_PROVIDER ?? (production ? 'off' : 'offline');
  const companionAccess = parsed.COMPANION_ACCESS ?? (production ? 'signed-in' : 'open');
  if (production && companionProvider === 'anthropic' && companionAccess === 'open') {
    // A paid model open to anyone who can reach the API is a spending risk, not a configuration choice.
    throw new Error('COMPANION_ACCESS=open is not allowed with COMPANION_PROVIDER=anthropic in production');
  }
  if (companionProvider === 'anthropic' && companionAccess === 'open') {
    console.warn('[api] COMPANION_ACCESS=open with a paid model: only the spending caps limit use.');
  }
  return {
    ...parsed,
    COMPANION_PROVIDER: companionProvider,
    COMPANION_ACCESS: companionAccess,
    COMPANION_DISABLED: parsed.COMPANION_DISABLED ?? false,
    COMPANION_REQUIRE_VERIFIED_EMAIL: parsed.COMPANION_REQUIRE_VERIFIED_EMAIL ?? production,
    BETTER_AUTH_SECRET: secret,
    MAIL_TRANSPORT: mailTransport,
    production,
    SMTP_REQUIRE_TLS: production && (parsed.SMTP_URL?.startsWith('smtp://') ?? false),
    AUTH_REQUIRE_EMAIL_VERIFICATION: requireEmailVerification,
    APP_URL: parsed.APP_URL ?? corsOrigins[0] ?? 'http://localhost:3000',
    corsOrigins,
    trustedOrigins: [...corsOrigins, `${parsed.APP_SCHEME}://`],
  };
}
