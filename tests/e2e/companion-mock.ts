import type { Page, Route } from '@playwright/test';
import { API_ORIGIN } from './ports';

/**
 * A mocked companion API for the web and Expo screen tests: they cover the
 * screens, what they send and how they treat each kind of reply. The endpoint
 * itself is tested in apps/api.
 */
export const API = `${API_ORIGIN}/v1/companion`;

export type Status = { available: boolean; signInRequired: boolean; provider: string | null };
export type Reply = { status?: number; headers?: Record<string, string>; body: string; delayMs?: number };
export type SentRequest = {
  locale: string;
  date: string;
  place: { name: string };
  settings: unknown;
  chart: Record<string, unknown> | null;
  messages: Array<{ role: string; content: string; signature?: string }>;
};

export const sse = (...events: Array<[string, unknown]>) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');
/** The real server signs each reply (see apps/api routes/companion.ts); the mock signs with a fixed marker. */
export const SIGNATURE = 'v1.mock-signature';
export const done = (model = 'claude-test') => ['done', { stop: 'end', model, signature: SIGNATURE }] as [string, unknown];

function cors(route: Route) {
  return {
    'Access-Control-Allow-Origin': route.request().headers()['origin'] ?? '*',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Expose-Headers': 'Retry-After',
  };
}

/** Mocks GET (status) and POST (replies, used in order; the last repeats). Returns the POST bodies; reports go to `sent.reports`. */
export async function mockCompanion(page: Page, replies: Reply[], status: Status = { available: true, signInRequired: false, provider: 'anthropic' }) {
  const sent: SentRequest[] & { reports?: Array<Record<string, unknown>> } = [];
  const reports: Array<Record<string, unknown>> = [];
  sent.reports = reports;
  let n = 0;
  await page.route(`${API}/reports`, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(route) });
    reports.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill({ status: 201, contentType: 'application/json', headers: cors(route), body: '{"id":"r1"}' });
  });
  await page.route(API, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(route) });
    if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', headers: cors(route), body: JSON.stringify(status) });
    sent.push(req.postDataJSON() as SentRequest);
    const reply = replies[Math.min(n++, replies.length - 1)]!;
    if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs));
    return route
      .fulfill({
        status: reply.status ?? 200,
        headers: { ...cors(route), 'Content-Type': reply.status && reply.status >= 400 ? 'application/json' : 'text/event-stream', ...reply.headers },
        body: reply.body,
      })
      .catch(() => {}); // the page may have aborted the request
  });
  return sent;
}
