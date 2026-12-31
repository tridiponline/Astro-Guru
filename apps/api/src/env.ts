import { randomBytes } from 'node:crypto';
import { z } from 'zod';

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
});

export type Env = Omit<z.infer<typeof EnvSchema>, 'COMPANION_PROVIDER' | 'COMPANION_ACCESS'> & {
  BETTER_AUTH_SECRET: string;
  corsOrigins: string[];
  COMPANION_PROVIDER: 'off' | 'offline' | 'anthropic';
  COMPANION_ACCESS: 'open' | 'signed-in';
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
    console.warn('[api] COMPANION_ACCESS=open: anyone who can reach the API can use the companion (rate limits still apply).');
  }
  return {
    ...parsed,
    COMPANION_PROVIDER: companionProvider,
    COMPANION_ACCESS: companionAccess,
    BETTER_AUTH_SECRET: secret,
    corsOrigins: parsed.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  };
}
