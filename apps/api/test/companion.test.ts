import { afterEach, describe, expect, it, vi } from 'vitest';
import { offlineProvider, type CompanionEvent, type CompanionProvider, type ModelInput } from '@astro-guru/ai';
import { createApp } from '../src/app';
import type { CompanionRouteOptions } from '../src/routes/companion';

const VARANASI = { name: 'Varanasi', region: 'Uttar Pradesh', countryCode: 'IN', latitude: 25.3167, longitude: 83.0104, timeZone: 'Asia/Kolkata' };
/** 07:00 IST on Thursday 15 January 2026. */
const NOW = Date.parse('2026-01-15T01:30:00Z');
const QUESTION = 'What is the tithi today?';

const body = (extra: Record<string, unknown> = {}) => ({
  locale: 'en',
  date: '2026-01-15',
  place: VARANASI,
  settings: { lunarMonthSystem: 'purnimanta', riseSet: 'upper-limb-refracted' },
  messages: [{ role: 'user', content: QUESTION }],
  ...extra,
});

function appWith(companion: Partial<CompanionRouteOptions> & { provider: CompanionProvider | null }) {
  return createApp({ corsOrigins: ['http://localhost:3000'], companion: { access: 'open', now: () => NOW, ...companion } });
}

function post(app: ReturnType<typeof createApp>, payload: unknown, headers: Record<string, string> = {}) {
  return app.request('/v1/companion', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload) });
}

/** Parses a complete SSE body into events. */
async function events(res: Response) {
  const out: Array<{ event: string; data: unknown }> = [];
  for (const block of (await res.text()).split('\n\n')) {
    if (!block.trim()) continue;
    const event = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';
    const data = block
      .split('\n')
      .filter((l) => l.startsWith('data: '))
      .map((l) => l.slice(6))
      .join('\n');
    out.push({ event, data: JSON.parse(data) });
  }
  return out;
}

/** A provider that records its input and replays scripted events. */
function scripted(script: CompanionEvent[] | ((signal?: AbortSignal) => AsyncIterable<CompanionEvent>)) {
  const seen: ModelInput[] = [];
  const provider: CompanionProvider = {
    id: 'anthropic:test-model',
    async *stream(input, signal) {
      seen.push(input);
      if (typeof script === 'function') yield* script(signal);
      else yield* script;
    },
  };
  return { provider, seen };
}

afterEach(() => vi.restoreAllMocks());

describe('POST /v1/companion', () => {
  it('reports itself unavailable and answers 503 when no provider is configured', async () => {
    const app = createApp({ corsOrigins: [] });
    expect(await (await app.request('/v1/companion')).json()).toEqual({ available: false, signInRequired: false, provider: null });
    const res = await post(app, body());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ message: 'The companion is not configured on this server' });
  });

  it('streams the offline reply as server-sent events', async () => {
    const app = appWith({ provider: offlineProvider({ chunkSize: 16 }) });
    expect(await (await app.request('/v1/companion')).json()).toEqual({ available: true, signInRequired: false, provider: 'offline' });
    const res = await post(app, body());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const evs = await events(res);
    expect(evs.at(-1)).toEqual({ event: 'done', data: { stop: 'end', model: 'offline' } });
    const text = evs.filter((e) => e.event === 'text').map((e) => (e.data as { text: string }).text).join('');
    expect(text).toContain('Offline demo');
    expect(text).toContain('Tithi: Krishna Paksha Dwadashi (tithi 27 of 30) from 17:53 (2026-01-14) until 20:16');
  });

  it('grounds the model in a Panchang the server computed, never in client-sent sky data', async () => {
    const { provider, seen } = scripted([
      { type: 'text', text: 'Dwadashi.' },
      { type: 'done', stop: 'end', model: 'test-model' },
    ]);
    const app = appWith({ provider });
    // A client trying to smuggle its own "data" alongside the schema fields.
    const res = await post(app, body({ panchang: { tithi: 'SMUGGLED_TITHI' }, context: 'SMUGGLED_SUN', name: 'SMUGGLED_NAME' }));
    expect(res.status).toBe(200);
    expect(await events(res)).toEqual([
      { event: 'text', data: { text: 'Dwadashi.' } },
      { event: 'done', data: { stop: 'end', model: 'test-model' } },
    ]);
    const input = seen[0]!;
    expect(input.context).toMatch(/^<app_data>\n/);
    expect(input.context).toContain('Current local time at the place: 2026-01-15 07:00.');
    expect(input.context).toContain('- Sunrise 06:45; sunset 17:29');
    expect(input.context).toContain('Reply in English.');
    expect(JSON.stringify(input)).not.toContain('SMUGGLED');
    expect(input.messages).toEqual([{ role: 'user', content: QUESTION }]);
  });

  it('rejects invalid conversations before streaming', async () => {
    const app = appWith({ provider: offlineProvider() });
    const res = await post(app, body({ messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }] }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
    expect((await post(app, body({ date: '1850-01-01' }))).status).toBe(400);
  });

  it('passes a refusal through so the client can discard the partial reply', async () => {
    const { provider } = scripted([
      { type: 'text', text: 'Partial' },
      { type: 'done', stop: 'refusal', model: 'test-model' },
    ]);
    const evs = await events(await post(appWith({ provider }), body()));
    expect(evs.at(-1)).toEqual({ event: 'done', data: { stop: 'refusal', model: 'test-model' } });
  });

  it('turns provider failures into error events without logging request content', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const overloaded = scripted(async function* () {
      yield { type: 'text', text: 'Hel' };
      throw Object.assign(new Error(`overloaded while answering ${QUESTION}`), { name: 'APIError', status: 529 });
    });
    expect((await events(await post(appWith({ provider: overloaded.provider }), body()))).at(-1)).toEqual({ event: 'error', data: { error: 'busy' } });
    const broken = scripted(async function* () {
      throw new Error(QUESTION);
    });
    expect((await events(await post(appWith({ provider: broken.provider }), body()))).at(-1)).toEqual({ event: 'error', data: { error: 'upstream' } });
    const silent = scripted([]);
    expect((await events(await post(appWith({ provider: silent.provider }), body()))).at(-1)).toEqual({ event: 'error', data: { error: 'upstream' } });
    expect(log).toHaveBeenCalledWith('[api] companion provider error', 'APIError', '529');
    expect(JSON.stringify(log.mock.calls)).not.toContain(QUESTION);
  });

  it('stops a reply that runs past the time limit', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const hanging = scripted(async function* (signal) {
      yield { type: 'text', text: 'Thinking' };
      await new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
    });
    const evs = await events(await post(appWith({ provider: hanging.provider, timeoutMs: 50 }), body()));
    expect(evs.at(-1)).toEqual({ event: 'error', data: { error: 'timeout' } });
    expect(log).toHaveBeenCalled();
  });

  it('requires a session when access is signed-in', async () => {
    const { provider } = scripted([{ type: 'done', stop: 'end', model: 'm' }]);
    const app = appWith({
      provider,
      access: 'signed-in',
      resolveUser: async (h) => (h.get('authorization') === 'Bearer good' ? 'user-1' : null),
    });
    expect(await (await app.request('/v1/companion')).json()).toMatchObject({ available: true, signInRequired: true, provider: 'anthropic' });
    expect((await post(app, body())).status).toBe(401);
    expect((await post(app, body(), { Authorization: 'Bearer bad' })).status).toBe(401);
    expect((await post(app, body(), { Authorization: 'Bearer good' })).status).toBe(200);
    expect(() => createApp({ corsOrigins: [], companion: { provider, access: 'signed-in' } })).toThrow(/resolveUser/);
  });

  it('rate-limits per account when signed in, otherwise per address', async () => {
    const { provider } = scripted([{ type: 'done', stop: 'end', model: 'm' }]);
    const app = appWith({ provider, perMinute: 2, perDay: 3, resolveUser: async (h) => h.get('authorization')?.slice(7) ?? null });
    const as = (user: string) => ({ Authorization: `Bearer ${user}` });
    expect((await post(app, body(), as('a'))).status).toBe(200);
    expect((await post(app, body(), as('a'))).status).toBe(200);
    const limited = await post(app, body(), as('a'));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await post(app, body(), as('b'))).status).toBe(200);
    // Anonymous callers share their address's budget.
    const ip = { 'X-Forwarded-For': '203.0.113.9' };
    expect((await post(app, body(), ip)).status).toBe(200);
    expect((await post(app, body(), ip)).status).toBe(200);
    expect((await post(app, body(), ip)).status).toBe(429);
  });
});
