import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { errorResponse, rateLimit } from './http';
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
  extraRoutes?: (app: Hono) => void;
}

/**
 * Builds the HTTP application. Logging is deliberately minimal: method, path
 * (no query string — it can contain coordinates), status and duration.
 */
export function createApp(opts: AppOptions): Hono {
  const app = new Hono();

  app.use(async (c, next) => {
    const started = Date.now();
    await next();
    if (process.env.NODE_ENV !== 'test') {
      console.info(`[api] ${c.req.method} ${new URL(c.req.url).pathname} ${c.res.status} ${Date.now() - started}ms`);
    }
  });
  app.use(secureHeaders());
  app.use(
    cors({
      origin: opts.corsOrigins,
      credentials: true,
      allowHeaders: ['Content-Type', 'Authorization', 'If-Match'],
      exposeHeaders: ['ETag', 'RateLimit-Limit', 'RateLimit-Remaining', 'Retry-After'],
    }),
  );
  app.use(bodyLimit({ maxSize: 256 * 1024 }));

  app.get('/health', (c) => c.json({ ok: true }));
  app.use('/v1/panchang/*', rateLimit({ windowMs: 60_000, max: opts.computeRateLimitPerMinute ?? 120 }));
  // A Muhurat search computes up to 62 days, so it shares the ICS export's tighter budget.
  app.use('/v1/muhurat', rateLimit({ windowMs: 60_000, max: Math.ceil((opts.computeRateLimitPerMinute ?? 120) / 10) }));
  app.use('/v1/calendar.ics', rateLimit({ windowMs: 60_000, max: Math.ceil((opts.computeRateLimitPerMinute ?? 120) / 10) }));
  app.route('/v1/companion', companionRoutes(opts.companion ?? { provider: null, access: 'open' }));
  app.route('/v1', publicRoutes);
  opts.extraRoutes?.(app);

  app.notFound((c) => c.json({ error: 'not_found', message: 'Not found' }, 404));
  app.onError(errorResponse);
  return app;
}
