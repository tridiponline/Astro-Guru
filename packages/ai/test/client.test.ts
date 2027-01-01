import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  COMPANION_LIMITS,
  CompanionMessageSchema,
  CompanionRequestError,
  conversationFor,
  parseServerSentEvents,
  reportCompanionReply,
  streamCompanion,
  type CompanionStreamEvent,
} from '../src';

async function* from(chunks: string[]) {
  for (const c of chunks) yield c;
}

async function all<T>(it: AsyncIterable<T>) {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

const SSE = 'event: text\ndata: {"text":"Na"}\n\nevent: text\ndata: {"text":"mas\\nte"}\n\nevent: done\ndata: {"stop":"end","model":"m","signature":"sig"}\n\n';

function sseResponse(body: BodyInit, init: ResponseInit = {}) {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' }, ...init });
}

const REQUEST = {
  locale: 'en' as const,
  date: '2026-01-15',
  place: { name: 'Varanasi', latitude: 25.3167, longitude: 83.0104, timeZone: 'Asia/Kolkata' },
  settings: { lunarMonthSystem: 'purnimanta' as const, riseSet: 'upper-limb-refracted' as const },
  messages: [{ role: 'user' as const, content: 'Tithi?' }],
};

describe('conversationFor', () => {
  it('sends earlier exchanges oldest first with their signatures, then the question', () => {
    expect(
      conversationFor(
        [
          { question: 'A?', answer: 'a.', signature: 'sa' },
          { question: 'B?', answer: 'b.', signature: 'sb' },
        ],
        '  C? ',
      ),
    ).toEqual([
      { role: 'user', content: 'A?' },
      { role: 'assistant', content: 'a.', signature: 'sa' },
      { role: 'user', content: 'B?' },
      { role: 'assistant', content: 'b.', signature: 'sb' },
      { role: 'user', content: 'C?' },
    ]);
  });

  it('leaves out exchanges the server would not accept back: unsigned or too long to send unchanged', () => {
    const long = 'x'.repeat(COMPANION_LIMITS.maxAssistantChars + 1);
    expect(
      conversationFor(
        [
          { question: 'A?', answer: 'a.', signature: 'sa' },
          { question: 'B?', answer: 'b.' },
          { question: 'C?', answer: long, signature: 'sc' },
        ],
        'D?',
      ),
    ).toEqual([
      { role: 'user', content: 'A?' },
      { role: 'assistant', content: 'a.', signature: 'sa' },
      { role: 'user', content: 'D?' },
    ]);
  });

  it('always fits the request limits, keeping the most recent acceptable exchanges', async () => {
    const text = (max: number) => fc.string({ minLength: 1, maxLength: max }).filter((s) => s.trim().length > 0);
    await fc.assert(
      fc.property(
        fc.array(fc.record({ question: text(COMPANION_LIMITS.maxUserChars), answer: text(9000), signature: fc.option(fc.constant('sig'), { nil: undefined }) }), {
          maxLength: 30,
        }),
        text(2000),
        (history, q) => {
          const msgs = conversationFor(history, q);
          expect(msgs.length).toBeLessThanOrEqual(COMPANION_LIMITS.maxMessages);
          expect(msgs.reduce((n, m) => n + m.content.length, 0)).toBeLessThanOrEqual(COMPANION_LIMITS.maxTotalChars);
          expect(msgs.at(-1)).toEqual({ role: 'user', content: q.trim() });
          msgs.forEach((m, i) => {
            expect(m.role).toBe(i % 2 === 0 ? 'user' : 'assistant');
            expect(CompanionMessageSchema.safeParse(m).success).toBe(true);
          });
          // Whatever was kept is the most recent part of the acceptable history, unchanged.
          const acceptable = history.filter((h) => h.signature && h.answer.length <= COMPANION_LIMITS.maxAssistantChars);
          const kept = (msgs.length - 1) / 2;
          expect(msgs.filter((m) => m.role === 'assistant').map((m) => m.content)).toEqual(acceptable.slice(acceptable.length - kept).map((h) => h.answer));
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('parseServerSentEvents', () => {
  it('reassembles events split anywhere across chunks', async () => {
    const expected = await all(parseServerSentEvents(from([SSE])));
    expect(expected).toEqual([
      { event: 'text', data: '{"text":"Na"}' },
      { event: 'text', data: '{"text":"mas\\nte"}' },
      { event: 'done', data: '{"stop":"end","model":"m","signature":"sig"}' },
    ]);
    await fc.assert(
      fc.asyncProperty(fc.array(fc.integer({ min: 1, max: SSE.length - 1 }), { maxLength: 8 }), async (cuts) => {
        const points = [...new Set(cuts)].sort((a, b) => a - b);
        const chunks = [0, ...points].map((p, i) => SSE.slice(p, points[i] ?? SSE.length));
        expect(await all(parseServerSentEvents(from(chunks)))).toEqual(expected);
      }),
    );
  });

  it('joins multi-line data and accepts CRLF', async () => {
    expect(await all(parseServerSentEvents(from(['event: x\r\ndata: a\r\ndata: b\r\n\r\n'])))).toEqual([{ event: 'x', data: 'a\nb' }]);
  });
});

describe('streamCompanion', () => {
  it('posts the request and yields text then done', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const events = await all(
      streamCompanion(REQUEST, {
        baseUrl: 'https://api.example/',
        credentials: 'include',
        fetch: async (url, init) => {
          seen = { url, init };
          return sseResponse(SSE);
        },
      }),
    );
    expect(seen?.url).toBe('https://api.example/v1/companion');
    expect(seen?.init.method).toBe('POST');
    expect(seen?.init.credentials).toBe('include');
    // The place leaves the device rounded to about 1 km (coarsePlace); everything else unchanged.
    expect(JSON.parse(String(seen?.init.body))).toEqual({ ...REQUEST, place: { ...REQUEST.place, latitude: 25.32, longitude: 83.01 } });
    expect(events).toEqual<CompanionStreamEvent[]>([
      { type: 'text', text: 'Na' },
      { type: 'text', text: 'mas\nte' },
      { type: 'done', stop: 'end', model: 'm', signature: 'sig' },
    ]);
  });

  it('maps refusals before streaming to failures the UI can explain', async () => {
    const fail = async (status: number, headers: Record<string, string> = {}) => {
      try {
        await all(streamCompanion(REQUEST, { baseUrl: 'x', fetch: async () => new Response('{}', { status, headers }) }));
      } catch (e) {
        return e as CompanionRequestError;
      }
      throw new Error('expected a failure');
    };
    expect((await fail(401)).failure).toBe('sign-in');
    expect((await fail(503)).failure).toBe('unavailable');
    expect((await fail(400)).failure).toBe('invalid');
    const limited = await fail(429, { 'Retry-After': '42' });
    expect([limited.failure, limited.retryAfter]).toEqual(['rate-limited', 42]);
    // The server's error code says which limit applies.
    const coded = async (status: number, error: string) => {
      try {
        await all(streamCompanion(REQUEST, { baseUrl: 'x', fetch: async () => Response.json({ error, message: 'm' }, { status }) }));
      } catch (e) {
        return (e as CompanionRequestError).failure;
      }
      throw new Error('expected a failure');
    };
    expect(await coded(503, 'companion_paused')).toBe('paused');
    expect(await coded(503, 'companion_budget')).toBe('budget');
    expect(await coded(429, 'companion_quota')).toBe('quota');
    expect(await coded(503, 'companion_busy')).toBe('busy');
    expect(await coded(429, 'companion_blocked')).toBe('rate-limited');
    expect(await coded(403, 'email_unverified')).toBe('verify-email');
    expect(await coded(429, 'something_new')).toBe('rate-limited');
    const offline = await all(
      streamCompanion(REQUEST, {
        baseUrl: 'x',
        fetch: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    ).catch((e: CompanionRequestError) => e.failure);
    expect(offline).toBe('network');
  });

  it('reports a stream that ends without done as an error, and an abort as nothing', async () => {
    expect(await all(streamCompanion(REQUEST, { baseUrl: 'x', fetch: async () => sseResponse('event: text\ndata: {"text":"Hal"}\n\n') }))).toEqual([
      { type: 'text', text: 'Hal' },
      { type: 'error', error: 'upstream' },
    ]);
    const ac = new AbortController();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: text\ndata: {"text":"Hal"}\n\n'));
        ac.signal.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
      },
    });
    const got: CompanionStreamEvent[] = [];
    for await (const e of streamCompanion(REQUEST, { baseUrl: 'x', signal: ac.signal, fetch: async () => sseResponse(body) })) {
      got.push(e);
      ac.abort();
    }
    expect(got).toEqual([{ type: 'text', text: 'Hal' }]);
  });
});

describe('reportCompanionReply', () => {
  const report = { reason: 'frightening' as const, question: 'Q', reply: 'A', signature: 'v1.s', model: 'm', locale: 'en' as const };

  it('posts the report as JSON and surfaces refusals', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    await reportCompanionReply(report, {
      baseUrl: 'https://api.test/',
      credentials: 'include',
      fetch: async (url, init) => {
        calls.push({ url, init });
        return Response.json({ id: 'r1' }, { status: 201 });
      },
    });
    expect(calls[0]!.url).toBe('https://api.test/v1/companion/reports');
    expect(calls[0]!.init).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual(report);

    const refused = await reportCompanionReply(report, {
      baseUrl: 'x',
      fetch: async () => new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }),
    }).catch((e: CompanionRequestError) => [e.failure, e.retryAfter]);
    expect(refused).toEqual(['rate-limited', 60]);
  });
});
