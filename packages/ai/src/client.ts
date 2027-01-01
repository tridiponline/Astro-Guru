import { coarsePlace } from '@astro-guru/domain';
import { COMPANION_LIMITS, type CompanionMessage, type CompanionReportInput, type CompanionRequestInput } from './schemas';
import type { CompanionStop } from './provider';

/**
 * Client side of `POST /v1/companion`, shared by the web and mobile apps:
 * builds the conversation to send and reads the server-sent events back.
 */

/** A finished question and answer that can be sent back as context. */
export interface CompanionExchange {
  question: string;
  answer: string;
  /** The server's signature of `answer` (from the `done` event); replies without one are not sent back. */
  signature?: string;
}

/**
 * The messages for a new question: as many of the most recent completed
 * exchanges as fit the request limits, then the question. Unanswered,
 * refused or stopped questions are not part of `history`; an exchange whose
 * reply has no signature or is too long to send back unchanged is skipped
 * (the server only accepts replies exactly as it signed them).
 */
export function conversationFor(history: readonly CompanionExchange[], question: string): CompanionMessage[] {
  const q = question.trim();
  const out: CompanionMessage[] = [{ role: 'user', content: q }];
  let chars = q.length;
  for (let i = history.length - 1; i >= 0; i--) {
    const { question: hq, answer: ha, signature } = history[i]!;
    const hqt = hq.trim();
    if (!signature || !hqt || !ha.trim() || hqt.length > COMPANION_LIMITS.maxUserChars || ha.length > COMPANION_LIMITS.maxAssistantChars) continue;
    if (out.length + 2 > COMPANION_LIMITS.maxMessages || chars + hqt.length + ha.length > COMPANION_LIMITS.maxTotalChars) break;
    out.unshift({ role: 'user', content: hqt }, { role: 'assistant', content: ha, signature });
    chars += hqt.length + ha.length;
  }
  return out;
}

export type CompanionErrorCode = 'busy' | 'timeout' | 'upstream';

export type CompanionStreamEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; stop: CompanionStop; model: string; signature: string | null }
  | { type: 'error'; error: CompanionErrorCode };

/**
 * Why a request failed before any reply started. `paused`: the operator
 * stopped the companion; `budget`: the server's spending limit for the
 * day or month is used up; `quota`: this person's daily or monthly
 * allowance is used up; `busy`: too many replies at once.
 */
export type CompanionFailure =
  | 'unavailable'
  | 'sign-in'
  | 'verify-email'
  | 'rate-limited'
  | 'invalid'
  | 'network'
  | 'paused'
  | 'budget'
  | 'quota'
  | 'busy';

/** Error codes in the JSON body of a refused request (see apps/api routes/companion.ts). */
const FAILURE_BY_CODE: Record<string, CompanionFailure> = {
  companion_paused: 'paused',
  companion_budget: 'budget',
  companion_quota: 'quota',
  companion_busy: 'busy',
  companion_blocked: 'rate-limited',
  email_unverified: 'verify-email',
};

export class CompanionRequestError extends Error {
  constructor(
    readonly failure: CompanionFailure,
    readonly status: number | null,
    /** Seconds until another request is allowed, when rate-limited. */
    readonly retryAfter: number | null = null,
    options?: { cause?: unknown },
  ) {
    super(`Companion request failed: ${failure}${status ? ` (${status})` : ''}`, options);
    this.name = 'CompanionRequestError';
  }
}

function failureFor(status: number): CompanionFailure {
  if (status === 401 || status === 403) return 'sign-in';
  if (status === 429) return 'rate-limited';
  if (status === 503 || status === 404) return 'unavailable';
  if (status === 400 || status === 413) return 'invalid';
  return 'network';
}

/** Splits an SSE byte stream into events; tolerant of chunk boundaries anywhere. */
export async function* parseServerSentEvents(chunks: AsyncIterable<string>): AsyncGenerator<{ event: string; data: string }> {
  let buffer = '';
  const flush = function* (final: boolean) {
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = final ? '' : (blocks.pop() ?? '');
    for (const block of blocks) {
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (data.length) yield { event, data: data.join('\n') };
    }
  };
  for await (const chunk of chunks) {
    buffer += chunk;
    yield* flush(false);
  }
  buffer += '\n\n';
  yield* flush(true);
}

/** Reads a refused response into a CompanionRequestError. */
async function requestError(res: Response): Promise<CompanionRequestError> {
  const retry = Number(res.headers.get('Retry-After'));
  let code: string | undefined;
  if (!res.ok) {
    try {
      code = ((await res.json()) as { error?: unknown }).error as string | undefined;
    } catch {
      // Not JSON (a proxy's error page, say): the status decides.
    }
  }
  const failure: CompanionFailure = res.ok ? 'network' : ((code ? FAILURE_BY_CODE[code] : undefined) ?? failureFor(res.status));
  return new CompanionRequestError(failure, res.status, Number.isFinite(retry) && retry > 0 ? retry : null);
}

async function* decode(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield decoder.decode(value, { stream: true });
    }
    const rest = decoder.decode();
    if (rest) yield rest;
  } finally {
    reader.releaseLock();
  }
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface StreamCompanionOptions {
  /** API origin, e.g. `https://api.example.com`. */
  baseUrl: string;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** `include` sends the session cookie on the web. */
  credentials?: RequestCredentials;
  /** A fetch whose response body streams (on React Native, `expo/fetch`). */
  fetch?: FetchLike;
}

/**
 * Sends a question and yields the reply as it arrives. Throws
 * `CompanionRequestError` when the request is refused before streaming;
 * failures during the reply arrive as an `error` event. An abort ends the
 * iteration quietly.
 */
export async function* streamCompanion(request: CompanionRequestInput, opts: StreamCompanionOptions): AsyncGenerator<CompanionStreamEvent> {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  let res: Response;
  try {
    res = await doFetch(`${opts.baseUrl.replace(/\/$/, '')}/v1/companion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...opts.headers },
      // Places saved before positions were rounded at capture still leave the device rounded.
      body: JSON.stringify({ ...request, place: coarsePlace(request.place) }),
      signal: opts.signal,
      credentials: opts.credentials,
    });
  } catch (err) {
    if (opts.signal?.aborted) return;
    throw new CompanionRequestError('network', null, null, { cause: err });
  }
  if (!res.ok || !res.body) throw await requestError(res);
  let ended = false;
  try {
    for await (const { event, data } of parseServerSentEvents(decode(res.body))) {
      const payload = JSON.parse(data) as Record<string, unknown>;
      if (event === 'text' && typeof payload.text === 'string') yield { type: 'text', text: payload.text };
      else if (event === 'done') {
        ended = true;
        yield {
          type: 'done',
          stop: payload.stop as CompanionStop,
          model: String(payload.model ?? ''),
          signature: typeof payload.signature === 'string' ? payload.signature : null,
        };
      } else if (event === 'error') {
        ended = true;
        yield { type: 'error', error: (payload.error as CompanionErrorCode) ?? 'upstream' };
      }
    }
  } catch {
    if (opts.signal?.aborted) return;
    if (!ended) yield { type: 'error', error: 'upstream' };
    return;
  }
  if (!ended && !opts.signal?.aborted) yield { type: 'error', error: 'upstream' };
}

/** Sends a report about a reply to the operator. Throws CompanionRequestError when refused. */
export async function reportCompanionReply(report: CompanionReportInput, opts: Omit<StreamCompanionOptions, 'signal'> & { signal?: AbortSignal }): Promise<void> {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  let res: Response;
  try {
    res = await doFetch(`${opts.baseUrl.replace(/\/$/, '')}/v1/companion/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...opts.headers },
      body: JSON.stringify(report),
      signal: opts.signal,
      credentials: opts.credentials,
    });
  } catch (err) {
    throw new CompanionRequestError('network', null, null, { cause: err });
  }
  if (!res.ok) throw await requestError(res);
}
