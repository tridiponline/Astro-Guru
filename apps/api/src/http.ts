import { HTTPException } from 'hono/http-exception';
import { validator } from 'hono/validator';
import type { Context, MiddlewareHandler } from 'hono';
import { z } from 'zod';

/** Shared HTTP helpers: Zod validation, error bodies, a small rate limiter. */

export interface ErrorBody {
  error: string;
  message: string;
  issues?: Array<{ path: string; message: string }>;
}

export function zv<T extends z.ZodType>(target: 'query' | 'json', schema: T) {
  return validator(target, (value) => {
    const r = schema.safeParse(value);
    if (!r.success) {
      throw new HTTPException(400, { message: 'Invalid request', cause: r.error });
    }
    return r.data as z.output<T>;
  });
}

export function errorResponse(err: Error, c: Context): Response {
  if (err instanceof HTTPException) {
    if (err.res) return err.getResponse();
    const body: ErrorBody = { error: codeFor(err.status), message: err.message || 'Request failed' };
    if (err.cause instanceof z.ZodError) {
      body.issues = err.cause.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    }
    return c.json(body, err.status);
  }
  if (err instanceof RangeError) {
    // Engine input errors (unknown zone, invalid date) are client errors.
    return c.json({ error: 'invalid_request', message: err.message } satisfies ErrorBody, 400);
  }
  console.error('[api] unhandled error', describeError(err));
  return c.json({ error: 'internal', message: 'Internal server error' } satisfies ErrorBody, 500);
}

/**
 * A log line for an unexpected error that cannot contain personal data.
 * Messages are never logged: a database error's message holds the failed
 * query and its parameters (a synced document with names and birth details,
 * an email address). Only error names and Postgres SQLSTATE codes are kept.
 */
export function describeError(err: unknown): string {
  const parts: string[] = [];
  let e: unknown = err;
  for (let depth = 0; e && depth < 4; depth++) {
    if (typeof e !== 'object') {
      parts.push(typeof e);
      break;
    }
    const o = e as { name?: unknown; code?: unknown; cause?: unknown };
    const name = typeof o.name === 'string' ? o.name : 'Object';
    const code = typeof o.code === 'string' && /^[0-9A-Z_]{2,32}$/.test(o.code) ? ` code=${o.code}` : '';
    parts.push(`${name}${code}`);
    e = o.cause;
  }
  return parts.join(' <- ');
}

function codeFor(status: number): string {
  switch (status) {
    case 400:
      return 'invalid_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 413:
      return 'payload_too_large';
    case 429:
      return 'rate_limited';
    case 503:
      return 'unavailable';
    default:
      return 'error';
  }
}

/**
 * Fixed-window rate limiter keyed by client (see `clientKey`). In-memory, so
 * it limits per process; several instances behind a load balancer need an
 * edge limit as well. `cost` lets one request count as several (a long date
 * range, say). Expired entries are swept at most once per window, and the
 * oldest entries are dropped beyond `maxKeys`, so a flood of new keys costs
 * constant work per request.
 */
export function rateLimit(opts: {
  windowMs: number;
  max: number;
  key?: (c: Context) => string;
  cost?: (c: Context) => number | Promise<number>;
  maxKeys?: number;
  now?: () => number;
}): MiddlewareHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const maxKeys = opts.maxKeys ?? 50_000;
  const now = opts.now ?? Date.now;
  let nextSweep = 0;
  return async (c, next) => {
    const t = now();
    if (t >= nextSweep) {
      for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
      nextSweep = t + opts.windowMs;
    }
    const key = opts.key?.(c) ?? clientKey(c);
    const cost = Math.max(1, Math.ceil((await opts.cost?.(c)) ?? 1) || 1);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      entry = { count: 0, resetAt: t + opts.windowMs };
      hits.delete(key);
      hits.set(key, entry);
      // Map iteration is insertion order: the first keys are the oldest windows.
      while (hits.size > maxKeys) hits.delete(hits.keys().next().value!);
    }
    c.header('RateLimit-Limit', String(opts.max));
    if (entry.count + cost > opts.max) {
      c.header('RateLimit-Remaining', String(Math.max(0, opts.max - entry.count)));
      c.header('Retry-After', String(Math.ceil((entry.resetAt - t) / 1000)));
      throw new HTTPException(429, { message: 'Too many requests' });
    }
    entry.count += cost;
    c.header('RateLimit-Remaining', String(Math.max(0, opts.max - entry.count)));
    await next();
  };
}

/**
 * Caps how many requests of one kind run at once in this process; others get
 * 503 with Retry-After instead of queueing behind CPU-heavy work.
 */
export function concurrencyGate(opts: { max: number; retryAfterSeconds?: number }): MiddlewareHandler {
  let running = 0;
  return async (c, next) => {
    if (running >= opts.max) {
      c.header('Retry-After', String(opts.retryAfterSeconds ?? 2));
      throw new HTTPException(503, { message: 'Busy; try again shortly' });
    }
    running += 1;
    try {
      await next();
    } finally {
      running -= 1;
    }
  };
}

/** The variable `createApp` sets on every request: the verified client address (see client-address.ts). */
export type ClientVars = { clientAddress: string; clientKey: string };

/** The rate-limit key of the caller: IPv4 address or IPv6 /64, never taken from a client-supplied header. */
export function clientKey(c: Context): string {
  return (c.get('clientKey') as string | undefined) ?? 'unknown';
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cross-site request forgery guard for cookie-authenticated writes. A browser
 * always sends Origin on a cross-site POST/PUT/DELETE, so a write that carries
 * the session cookie must come from one of the app's own origins. Requests
 * with a bearer token (the mobile app) or without cookies are not affected.
 */
export function trustedOriginForCookies(origins: readonly string[]): MiddlewareHandler {
  const allowed = new Set(origins);
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();
    const cookie = c.req.header('cookie');
    const bearer = /^bearer\s/i.test(c.req.header('authorization') ?? '');
    if (cookie && !bearer) {
      const origin = c.req.header('origin');
      const site = c.req.header('sec-fetch-site');
      const ok = origin !== undefined ? allowed.has(origin) || origin === new URL(c.req.url).origin : site === undefined || site === 'same-origin' || site === 'none';
      if (!ok) throw new HTTPException(403, { message: 'This request must come from the Astro Guru app' });
    }
    return next();
  };
}
