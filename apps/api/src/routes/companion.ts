import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { streamSSE } from 'hono/streaming';
import { buildCompanionContext, buildModelInput, CompanionRequestSchema, type CompanionProvider } from '@astro-guru/ai';
import { clientKey, rateLimit, zv } from '../http';

/**
 * The AI companion: POST a question about the Panchang (and optionally a
 * shared chart) and receive the reply as server-sent events.
 *
 * The server recomputes the Panchang from the request's date and place, so
 * the model only ever sees engine output plus the conversation. Request and
 * reply bodies are never stored or logged.
 *
 * - GET  /v1/companion → { available, signInRequired, provider }
 * - POST /v1/companion → text/event-stream with
 *     event: text  data: {"text": "…"}            (repeated)
 *     event: done  data: {"stop": "end"|"length"|"refusal", "model": "…"}
 *     event: error data: {"error": "busy"|"timeout"|"upstream"}
 *   Errors before the stream starts are JSON bodies with 4xx/503 status.
 */

export type CompanionAccess = 'open' | 'signed-in';

export interface CompanionRouteOptions {
  /** `null` when no companion is configured: POST answers 503. */
  provider: CompanionProvider | null;
  access: CompanionAccess;
  /** Resolves the signed-in user from request headers (required when access is `signed-in`). */
  resolveUser?: (headers: Headers) => Promise<string | null>;
  perMinute?: number;
  perDay?: number;
  /** Upper bound for one reply, in milliseconds. */
  timeoutMs?: number;
  now?: () => number;
}

type Vars = { userId: string | null };

/** Sorts provider failures into codes the client can explain. */
function failureCode(err: unknown, timedOut: boolean): 'busy' | 'timeout' | 'upstream' {
  if (timedOut) return 'timeout';
  const status = typeof err === 'object' && err !== null && 'status' in err ? Number(err.status) : NaN;
  return status === 429 || status === 503 || status === 529 ? 'busy' : 'upstream';
}

export function companionRoutes(opts: CompanionRouteOptions) {
  const { provider, access } = opts;
  if (access === 'signed-in' && !opts.resolveUser) throw new Error('companion: signed-in access needs resolveUser');
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const providerKind = provider ? (provider.id.startsWith('anthropic:') ? 'anthropic' : provider.id) : null;
  // Signed-in people are limited per account, everyone else per address.
  const limitKey = (c: Context) => {
    const id = c.get('userId') as string | null | undefined;
    return id ? `user:${id}` : `ip:${clientKey(c)}`;
  };

  const r = new Hono<{ Variables: Vars }>();

  r.get('/', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ available: provider !== null, signInRequired: access === 'signed-in', provider: providerKind });
  });

  r.post(
    '/',
    async (c, next) => {
      if (!provider) throw new HTTPException(503, { message: 'The companion is not configured on this server' });
      const userId = opts.resolveUser ? await opts.resolveUser(c.req.raw.headers) : null;
      if (access === 'signed-in' && !userId) throw new HTTPException(401, { message: 'Sign in required' });
      c.set('userId', userId);
      await next();
    },
    rateLimit({ windowMs: 60_000, max: opts.perMinute ?? 6, key: limitKey }),
    rateLimit({ windowMs: 86_400_000, max: opts.perDay ?? 60, key: limitKey }),
    zv('json', CompanionRequestSchema),
    (c) => {
      const body = c.req.valid('json');
      const grounding = buildCompanionContext(body, now());
      const input = buildModelInput(body.locale, grounding.text, body.messages);
      const p = provider!;

      const res = streamSSE(c, async (stream) => {
        const aborted = new AbortController();
        stream.onAbort(() => aborted.abort());
        const timeout = AbortSignal.timeout(timeoutMs);
        const signal = AbortSignal.any([aborted.signal, timeout]);
        let finished = false;
        try {
          for await (const event of p.stream(input, signal)) {
            if (stream.aborted) return;
            if (event.type === 'text') {
              await stream.writeSSE({ event: 'text', data: JSON.stringify({ text: event.text }) });
            } else {
              finished = true;
              await stream.writeSSE({ event: 'done', data: JSON.stringify({ stop: event.stop, model: event.model }) });
            }
          }
          if (!finished && !stream.aborted) {
            await stream.writeSSE({ event: 'error', data: JSON.stringify({ error: failureCode(null, timeout.aborted) }) });
          }
        } catch (err) {
          if (stream.aborted) return;
          // Name and status only: provider messages can echo request content.
          const status = typeof err === 'object' && err !== null && 'status' in err ? String(err.status) : '-';
          console.error('[api] companion provider error', err instanceof Error ? err.name : typeof err, status);
          await stream.writeSSE({ event: 'error', data: JSON.stringify({ error: failureCode(err, timeout.aborted) }) });
        }
      });
      // After streamSSE (which sets no-cache): Hono merges context headers into the final response.
      c.header('Cache-Control', 'no-store');
      c.header('X-Accel-Buffering', 'no');
      return res;
    },
  );

  return r;
}
