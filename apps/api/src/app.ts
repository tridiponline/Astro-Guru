import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { limitKeyFor, parseTrustedProxies, resolveClientAddress, type TrustedProxies } from './client-address';
import { concurrencyGate, errorResponse, rateLimit, trustedOriginForCookies, type ClientVars } from './http';
import { companionRoutes, type CompanionRouteOptions } from './routes/companion';
import { publicRoutes } from './routes/public';

export interface AppOptions {
  /** Browser origins allowed to call the API with credentials. */
  corsOrigins: string[];
  /** Requests per minute per client for calculation endpoints. */
  computeRateLimitPerMinute?: number;
  /** AI companion at /v1/companion; reported as unavailable when omitted. */
  companion?: CompanionRouteOptions;
  /** Mounted under /api/auth/* and /v1/me when provided. */
  extraRoutes?: (app: Hono<{ Variables: ClientVars }>) => void;
  /**
   * The operator's reverse proxies (TRUSTED_PROXIES). X-Forwarded-For is
   * believed only when the connection comes from one of them.
   */
  trustedProxies?: TrustedProxies;
  /** The TCP peer's address; from the Node server by default (tests inject one). */
  peerAddress?: (c: Context) => string | null;
  /** Days of multi-day calculation per client per minute (a year-long calendar is 366). */
  computeDaysPerMinute?: number;
  /** CPU-heavy calculations (ranges, calendars, Muhurat searches) allowed at once. */
  maxHeavyConcurrent?: number;
}

function nodePeerAddress(c: Context): string | null {
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    // In-process requests (app.request in tests) have no socket.
    return null;
  }
}

/**
 * A request path safe to log. Better Auth puts the password-reset token in
 * the path (/api/auth/reset-password/<token>), and anyone holding a live one
 * can take over the account; any other long opaque segment is treated the same.
 */
export function redactPath(pathname: string): string {
  return pathname
    .replace(/(\/reset-password\/)[^/]+/, '$1:token')
    .split('/')
    .map((seg) => (/^[A-Za-z0-9_-]{20,}$/.test(seg) ? ':token' : seg))
    .join('/');
}

/**
 * Builds the HTTP application. Logging is deliberately minimal: method, path
 * (no query string — it can contain coordinates), status and duration.
 */
export function createApp(opts: AppOptions): Hono<{ Variables: ClientVars }> {
  const app = new Hono<{ Variables: ClientVars }>();
  const trusted = opts.trustedProxies ?? parseTrustedProxies('');
  const peerAddress = opts.peerAddress ?? nodePeerAddress;

  app.use(async (c, next) => {
    const started = Date.now();
    await next();
    if (process.env.NODE_ENV !== 'test') {
      console.info(`[api] ${c.req.method} ${redactPath(new URL(c.req.url).pathname)} ${c.res.status} ${Date.now() - started}ms`);
    }
  });
  // Who is calling, decided once: rate limits, abuse blocks and Better Auth use this.
  app.use(async (c, next) => {
    const address = resolveClientAddress(peerAddress(c), c.req.header('x-forwarded-for'), trusted);
    c.set('clientAddress', address);
    c.set('clientKey', limitKeyFor(address));
    await next();
  });
  app.use(secureHeaders());
  app.use(
    cors({
      origin: opts.corsOrigins,
      credentials: true,
      allowHeaders: ['Content-Type', 'Authorization', 'If-Match', 'X-Astro-Locale'],
      exposeHeaders: ['ETag', 'RateLimit-Limit', 'RateLimit-Remaining', 'Retry-After', 'Set-Auth-Token'],
    }),
  );
  app.use(bodyLimit({ maxSize: 256 * 1024 }));
  // Writes that act on a signed-in person with the session cookie must come from the app's own origins.
  const cookieOrigins = trustedOriginForCookies(opts.corsOrigins);
  for (const path of ['/v1/me', '/v1/me/*', '/v1/companion', '/v1/companion/*']) app.use(path, cookieOrigins);

  app.get('/health', (c) => c.json({ ok: true }));
  const perMinute = opts.computeRateLimitPerMinute ?? 120;
  app.use('/v1/panchang', rateLimit({ windowMs: 60_000, max: perMinute }));
  app.use('/v1/cities', rateLimit({ windowMs: 60_000, max: perMinute }));
  // Multi-day work is charged per computed day against a separate budget
  // (one request may cost up to 366 days), and only a few run at once so a
  // burst cannot starve the event loop. See routes/public.ts for the chunking.
  const heavy = concurrencyGate({ max: opts.maxHeavyConcurrent ?? 2 });
  const dayBudget = rateLimit({ windowMs: 60_000, max: opts.computeDaysPerMinute ?? 400, key: (c) => `days:${c.get('clientKey')}`, cost: requestedDays });
  for (const path of ['/v1/panchang/range', '/v1/muhurat', '/v1/calendar.ics']) {
    app.use(path, rateLimit({ windowMs: 60_000, max: Math.ceil(perMinute / 10) }), dayBudget, heavy);
  }
  app.route('/v1/companion', companionRoutes(opts.companion ?? { provider: null, access: 'open' }));
  app.route('/v1', publicRoutes);
  opts.extraRoutes?.(app);

  app.notFound((c) => c.json({ error: 'not_found', message: 'Not found' }, 404));
  app.onError(errorResponse);
  return app;
}

/**
 * Days a multi-day request asks for, read before validation (which rejects
 * bad values later; Hono caches the parsed body for the validator).
 */
async function requestedDays(c: Context): Promise<number> {
  const raw = c.req.method === 'GET' ? c.req.query('days') : ((await c.req.json().catch(() => null)) as { days?: unknown } | null)?.days;
  const days = Number(raw);
  return Number.isFinite(days) ? Math.min(Math.max(1, Math.ceil(days)), 366) : 1;
}
