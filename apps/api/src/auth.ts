import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer } from 'better-auth/plugins';
import { VERIFIED_CLIENT_HEADER } from './client-address';
import type { Database } from './db/client';
import { authSchema } from './db/schema';
import { describeError } from './http';

export interface AuthConfig {
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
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
 */
export function createAuth(db: Database, cfg: AuthConfig) {
  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg', schema: authSchema }),
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128 },
    secret: cfg.secret,
    baseURL: cfg.baseURL,
    trustedOrigins: cfg.trustedOrigins,
    advanced: { ipAddress: { ipAddressHeaders: [VERIFIED_CLIENT_HEADER], ipv6Subnet: 64 } },
    logger: { level: 'warn', log: safeAuthLog },
    plugins: [bearer()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
