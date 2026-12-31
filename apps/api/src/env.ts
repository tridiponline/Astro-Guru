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
});

export type Env = z.infer<typeof EnvSchema> & { BETTER_AUTH_SECRET: string; corsOrigins: string[] };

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
  return {
    ...parsed,
    BETTER_AUTH_SECRET: secret,
    corsOrigins: parsed.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  };
}
