import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { streamSSE } from 'hono/streaming';
import {
  buildCompanionContext,
  buildModelInput,
  catalogPlaceLabel,
  CompanionReportSchema,
  CompanionRequestSchema,
  type BilledUsage,
  type CompanionMessage,
  type CompanionProvider,
} from '@astro-guru/ai';
import { distanceKm, getCity } from '@astro-guru/domain/cities';
import { isRefusal, type CompanionGuard, type Refusal } from '../companion/guard';
import type { ReportStore } from '../companion/reports';
import { clientKey, describeError, rateLimit, zv, type ClientVars } from '../http';

/**
 * The AI companion: POST a question about the Panchang (and optionally a
 * shared chart) and receive the reply as server-sent events.
 *
 * The server recomputes the Panchang from the request's date and place, so
 * the model only ever sees engine output plus the conversation. Request and
 * reply bodies are never stored or logged.
 *
 * - GET  /v1/companion → { available, signInRequired, verifiedEmailRequired, provider }
 * - POST /v1/companion → text/event-stream with
 *     : keep-alive                                  (comment, while the model thinks)
 *     event: text  data: {"text": "…"}            (repeated)
 *     event: done  data: {"stop": "end"|"length"|"refusal", "model": "…", "signature": "…"|null}
 *     event: error data: {"error": "busy"|"timeout"|"upstream"}
 * - POST /v1/companion/reports {reason, note, question, reply, signature, model, locale}
 *     → 201 {id}: reports a reply for the operator to review
 *   Errors before the stream starts are JSON bodies with 4xx/503 status;
 *   spending-control refusals carry `error` companion_paused, companion_budget,
 *   companion_quota, companion_busy or companion_blocked, and Retry-After.
 *
 * Earlier replies sent back in `messages` must carry the signature the server
 * gave them in `done`: a signature binds a reply to the question before it,
 * so a client cannot put words in the companion's mouth.
 */

export type CompanionAccess = 'open' | 'signed-in';

export interface CompanionUser {
  id: string;
  emailVerified: boolean;
}

export interface CompanionRouteOptions {
  /** `null` when no companion is configured: POST answers 503. */
  provider: CompanionProvider | null;
  access: CompanionAccess;
  /** Resolves the signed-in user from request headers (required when access is `signed-in`). */
  resolveUser?: (headers: Headers) => Promise<CompanionUser | null>;
  /** Signed-in users must have verified their email address (production with a paid model). */
  requireVerifiedEmail?: boolean;
  /** Spending caps, quotas and the emergency stop; required for a paid provider (see server.ts). */
  guard?: CompanionGuard | null;
  /** Where reported replies are kept; reporting answers 503 when omitted. */
  reports?: ReportStore | null;
  /** Reports per person per day. */
  reportsPerDay?: number;
  /** Secret for reply signatures and address hashes; a random per-process key when omitted. */
  secret?: string;
  perMinute?: number;
  perDay?: number;
  /** Upper bound for one reply, in milliseconds. */
  timeoutMs?: number;
  /** Interval of SSE keep-alive comments, so proxies do not drop a reply while the model thinks. */
  keepAliveMs?: number;
  now?: () => number;
}

type Vars = ClientVars & { user: CompanionUser | null; subject: string };

/** Sorts provider failures into codes the client can explain. */
function failureCode(err: unknown, timedOut: boolean): 'busy' | 'timeout' | 'upstream' {
  if (timedOut) return 'timeout';
  const status = typeof err === 'object' && err !== null && 'status' in err ? Number(err.status) : NaN;
  return status === 429 || status === 503 || status === 529 ? 'busy' : 'upstream';
}

/** Usage a provider reported before failing (CompanionStreamError), if any. */
function partialUsageOf(err: unknown): BilledUsage[] | null {
  if (typeof err !== 'object' || err === null || !('partialUsage' in err)) return null;
  const u = (err as { partialUsage: unknown }).partialUsage;
  return Array.isArray(u) ? (u as BilledUsage[]) : null;
}

const REFUSAL_RESPONSE: Record<Refusal['reason'], { status: 429 | 503; error: string; message: string }> = {
  paused: { status: 503, error: 'companion_paused', message: 'The companion is paused' },
  'app-budget': { status: 503, error: 'companion_budget', message: 'The companion has reached its spending limit for now' },
  'user-quota': { status: 429, error: 'companion_quota', message: 'You have used your companion allowance for now' },
  busy: { status: 503, error: 'companion_busy', message: 'The companion is busy' },
  'user-busy': { status: 429, error: 'companion_busy', message: 'Wait for the current reply to finish' },
  blocked: { status: 429, error: 'companion_blocked', message: 'Too many rejected requests; try again later' },
};

function refusalResponse(c: Context, r: Refusal): Response {
  const { status, error, message } = REFUSAL_RESPONSE[r.reason];
  if ('retryAfter' in r) c.header('Retry-After', String(r.retryAfter));
  c.header('Cache-Control', 'no-store');
  return c.json({ error, message }, status);
}

/** Signs and verifies replies; derives opaque references for usage counters and the provider. */
export function companionKeys(secret: string | undefined) {
  const root = secret ?? randomBytes(32).toString('hex');
  const derive = (label: string) => createHmac('sha256', root).update(`astro-guru:${label}`).digest();
  const signKey = derive('companion-reply-signature-v1');
  const refKey = derive('companion-subject-ref-v1');
  const mac = (question: string, reply: string) =>
    createHmac('sha256', signKey).update(JSON.stringify(['v1', question, reply])).digest();
  return {
    sign: (question: string, reply: string) => `v1.${mac(question, reply).toString('base64url')}`,
    verify(question: string, reply: string, signature: string): boolean {
      if (!signature.startsWith('v1.')) return false;
      const given = Buffer.from(signature.slice(3), 'base64url');
      const expected = mac(question, reply);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
    /** A keyed hash, so usage rows and provider metadata never hold a raw address or account id. */
    ref: (value: string) => createHmac('sha256', refKey).update(value).digest('hex').slice(0, 32),
  };
}

/** True when every assistant turn carries this server's signature for the question before it. */
function signaturesValid(messages: readonly CompanionMessage[], keys: ReturnType<typeof companionKeys>): boolean {
  for (let i = 1; i < messages.length; i += 2) {
    const q = messages[i - 1];
    const a = messages[i];
    if (q?.role !== 'user' || a?.role !== 'assistant' || !keys.verify(q.content, a.content, a.signature)) return false;
  }
  return true;
}

const placeLabel = catalogPlaceLabel(getCity, distanceKm);

export function companionRoutes(opts: CompanionRouteOptions) {
  const { provider, access } = opts;
  if (access === 'signed-in' && !opts.resolveUser) throw new Error('companion: signed-in access needs resolveUser');
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const keepAliveMs = opts.keepAliveMs ?? 15_000;
  const guard = opts.guard ?? null;
  const keys = companionKeys(opts.secret);
  const providerKind = provider ? (provider.id.startsWith('anthropic:') ? 'anthropic' : provider.id) : null;
  const subjectKey = (c: Context) => c.get('subject') as string;

  const r = new Hono<{ Variables: Vars }>();

  r.get('/', async (c) => {
    c.header('Cache-Control', 'no-store');
    const enabled = provider !== null && (guard ? await guard.enabled() : true);
    const who = opts.resolveUser ? await opts.resolveUser(c.req.raw.headers) : null;
    return c.json({
      available: enabled,
      signedIn: who !== null,
      emailVerified: who?.emailVerified ?? false,
      signInRequired: access === 'signed-in',
      verifiedEmailRequired: access === 'signed-in' && !!opts.requireVerifiedEmail,
      provider: providerKind,
    });
  });

  /** Who is asking: resolves the account, applies sign-in rules and abuse blocks, and strikes rejected requests. */
  const identify = async (c: Context<{ Variables: Vars }>, next: () => Promise<void>) => {
    if (!provider) throw new HTTPException(503, { message: 'The companion is not configured on this server' });
    const user = opts.resolveUser ? await opts.resolveUser(c.req.raw.headers) : null;
    if (access === 'signed-in' && !user) throw new HTTPException(401, { message: 'Sign in required' });
    if (user && opts.requireVerifiedEmail && !user.emailVerified) {
      return c.json({ error: 'email_unverified', message: 'Verify your email address to use the companion' }, 403);
    }
    c.set('user', user);
    // Signed-in people are counted per account, everyone else per (hashed) address.
    c.set('subject', user ? `user:${user.id}` : `addr:${keys.ref(clientKey(c))}`);
    const blocked = guard?.blockedFor(subjectKey(c)) ?? 0;
    if (blocked > 0) return refusalResponse(c, { reason: 'blocked', retryAfter: blocked });
    await next();
    // Rejected requests count towards a temporary block (abuse detection). Errors
    // thrown further down have already become responses here (Hono's onError).
    if (c.res.status === 400 || c.res.status === 413 || c.res.status === 429) guard?.strike(subjectKey(c));
  };
  const smallBody = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: () => {
        throw new HTTPException(413, { message: 'Request too large' });
      },
    });

  r.post(
    '/reports',
    identify,
    smallBody(16 * 1024),
    rateLimit({ windowMs: 86_400_000, max: opts.reportsPerDay ?? 10, key: (c) => `report:${subjectKey(c)}` }),
    zv('json', CompanionReportSchema),
    async (c) => {
      if (!opts.reports) throw new HTTPException(503, { message: 'Reporting is not available on this server' });
      const report = c.req.valid('json');
      if (!keys.verify(report.question, report.reply, report.signature)) {
        throw new HTTPException(400, { message: 'Only replies from this server can be reported' });
      }
      const id = await opts.reports.add(keys.ref(subjectKey(c)), report, new Date(now()));
      console.warn(`[api] companion reply reported (${report.reason})`);
      c.header('Cache-Control', 'no-store');
      return c.json({ id }, 201);
    },
  );

  r.post(
    '/',
    identify,
    smallBody(64 * 1024),
    rateLimit({ windowMs: 60_000, max: opts.perMinute ?? 6, key: subjectKey }),
    rateLimit({ windowMs: 86_400_000, max: opts.perDay ?? 60, key: subjectKey }),
    zv('json', CompanionRequestSchema),
    async (c) => {
      const body = c.req.valid('json');
      if (!signaturesValid(body.messages, keys)) {
        throw new HTTPException(400, { message: 'The conversation contains a reply this server did not write' });
      }
      const subject = subjectKey(c);
      const grounding = buildCompanionContext(body, now(), { placeLabel });
      const input = buildModelInput(body.locale, grounding.text, body.messages, grounding.turnNote, keys.ref(subject));
      const question = body.messages[body.messages.length - 1]!.content;
      const inputChars =
        input.system.length + input.context.length + input.turnNote.length + input.messages.reduce((n, m) => n + m.content.length, 0);

      const admission = guard ? await guard.admit(subject, inputChars) : null;
      if (admission && isRefusal(admission)) return refusalResponse(c, admission);
      const settle = async (usage: readonly BilledUsage[] | null) => {
        try {
          await admission?.settle(usage);
        } catch (err) {
          console.error('[api] companion usage not recorded', describeError(err));
        }
      };
      const p = provider!;

      const res = streamSSE(c, async (stream) => {
        const aborted = new AbortController();
        stream.onAbort(() => aborted.abort());
        const timeout = AbortSignal.timeout(timeoutMs);
        const signal = AbortSignal.any([aborted.signal, timeout]);
        const keepAlive = setInterval(() => {
          if (!stream.aborted) void stream.write(': keep-alive\n\n').catch(() => {});
        }, keepAliveMs);
        let usage: readonly BilledUsage[] | null = null;
        let finished = false;
        let reply = '';
        try {
          // When the client goes away the loop keeps draining without writing: the
          // aborted provider then ends with the usage it saw, which is recorded.
          for await (const event of p.stream(input, signal)) {
            if (event.type === 'text') {
              reply += event.text;
              if (!stream.aborted) await stream.writeSSE({ event: 'text', data: JSON.stringify({ text: event.text }) });
            } else {
              finished = true;
              usage = event.usage;
              const signature = event.stop === 'refusal' || !reply ? null : keys.sign(question, reply);
              if (!stream.aborted) {
                await stream.writeSSE({ event: 'done', data: JSON.stringify({ stop: event.stop, model: event.model, signature }) });
              }
            }
          }
          if (!finished && !stream.aborted) {
            await stream.writeSSE({ event: 'error', data: JSON.stringify({ error: failureCode(null, timeout.aborted) }) });
          }
        } catch (err) {
          usage = partialUsageOf(err);
          if (stream.aborted) return;
          // Name and status only: provider messages can echo request content.
          const status = typeof err === 'object' && err !== null && 'status' in err ? String(err.status) : '-';
          console.error('[api] companion provider error', err instanceof Error ? err.name : typeof err, status);
          await stream.writeSSE({ event: 'error', data: JSON.stringify({ error: failureCode(err, timeout.aborted) }) });
        } finally {
          clearInterval(keepAlive);
          // A reply without a usage report is charged its worst case (see guard.ts).
          await settle(usage);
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
