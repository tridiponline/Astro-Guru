import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer } from 'better-auth/plugins';
import type { Database } from './db/client';
import { authSchema } from './db/schema';

export interface AuthConfig {
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
}

/**
 * Email + password accounts. Browsers use the HttpOnly session cookie;
 * the mobile app uses the bearer token returned in `set-auth-token`.
 */
export function createAuth(db: Database, cfg: AuthConfig) {
  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg', schema: authSchema }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    secret: cfg.secret,
    baseURL: cfg.baseURL,
    trustedOrigins: cfg.trustedOrigins,
    plugins: [bearer()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
