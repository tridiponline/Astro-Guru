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
});

export type Env = Omit<
  z.infer<typeof EnvSchema>,
  'COMPANION_PROVIDER' | 'COMPANION_ACCESS' | 'COMPANION_DISABLED' | 'COMPANION_REQUIRE_VERIFIED_EMAIL'
> & {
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
  const parsed = EnvSchema.parse(source);
  if (parsed.NODE_ENV === 'production') {
    if (!parsed.BETTER_AUTH_SECRET) throw new Error('BETTER_AUTH_SECRET is required in production');
    if (!parsed.DATABASE_URL) throw new Error('DATABASE_URL is required in production');
  }
  let secret = parsed.BETTER_AUTH_SECRET;
  if (!secret) {
    secret = randomBytes(32).toString('hex');
    console.warn('[api] BETTER_AUTH_SECRET not set: using a random secret; sessions end when the server restarts.');
  }
  const production = parsed.NODE_ENV === 'production';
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
    corsOrigins: parsed.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  };
}
