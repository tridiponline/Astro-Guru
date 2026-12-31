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
  console.error('[api] unhandled error', err.name, err.message);
  return c.json({ error: 'internal', message: 'Internal server error' } satisfies ErrorBody, 500);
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
    default:
      return 'error';
  }
}

/**
 * Fixed-window rate limiter keyed by client address. In-memory, so it limits
 * per process; production behind several instances should add an edge limit.
 */
export function rateLimit(opts: { windowMs: number; max: number; key?: (c: Context) => string }): MiddlewareHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return async (c, next) => {
    const now = Date.now();
    const key = opts.key?.(c) ?? clientKey(c);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      hits.set(key, entry);
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }
    entry.count += 1;
    c.header('RateLimit-Limit', String(opts.max));
    c.header('RateLimit-Remaining', String(Math.max(0, opts.max - entry.count)));
    if (entry.count > opts.max) {
      c.header('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      throw new HTTPException(429, { message: 'Too many requests' });
    }
    await next();
  };
}

export function clientKey(c: Context): string {
  const fwd = c.req.header('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]!.trim();
  return c.req.header('x-real-ip') ?? 'local';
}
