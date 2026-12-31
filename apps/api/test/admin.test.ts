import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { ModelPrice } from '@astro-guru/ai';
import { CompanionGuard, DEFAULT_SPEND_LIMITS } from '../src/companion/guard';
import { memoryReportStore } from '../src/companion/reports';
import { memoryUsageStore } from '../src/companion/usage-store';
import { errorResponse } from '../src/http';
import { adminRoutes } from '../src/routes/admin';

const TOKEN = 'admin-token-'.padEnd(48, 'z');
const NOW = Date.UTC(2026, 0, 15, 12);
const PRICE: ModelPrice = { inputPerMTok: 1, outputPerMTok: 10, cacheWritePerMTok: 1, cacheReadPerMTok: 0.1 };

function setup() {
  const store = memoryUsageStore();
  const guard = new CompanionGuard({
    store,
    limits: DEFAULT_SPEND_LIMITS,
    model: 'test-model',
    priceOf: () => PRICE,
    maxOutputTokens: 1000,
    now: () => NOW,
  });
  const reports = memoryReportStore();
  const app = new Hono();
  app.route('/v1/admin', adminRoutes({ token: TOKEN, guard, store, reports, now: () => NOW }));
  app.onError(errorResponse);
  return { app, guard, store, reports };
}

const auth = { Authorization: `Bearer ${TOKEN}` };

describe('admin endpoints', () => {
  it('refuse requests without the exact token', async () => {
    const { app } = setup();
    expect((await app.request('/v1/admin/companion')).status).toBe(401);
    expect((await app.request('/v1/admin/companion', { headers: { Authorization: `Bearer ${TOKEN}x` } })).status).toBe(401);
    expect((await app.request('/v1/admin/companion', { headers: { Authorization: TOKEN } })).status).toBe(401);
    expect(() => adminRoutes({ token: 'short', guard: null, store: memoryUsageStore() })).toThrow(/32/);
  });

  it('show usage totals and the heaviest subjects, with counts only', async () => {
    const { app, store } = setup();
    const delta = { requests: 2, inputTokens: 100, outputTokens: 50, cacheWriteTokens: 0, cacheReadTokens: 0, costMicroUsd: 1_500_000 };
    await store.record(
      [
        { subject: 'app', period: 'd:2026-01-15' },
        { subject: 'app', period: 'm:2026-01' },
        { subject: 'user:abc', period: 'd:2026-01-15' },
        { subject: 'user:abc', period: 'm:2026-01' },
      ],
      delta,
    );
    const res = await app.request('/v1/admin/companion', { headers: auth });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      configured: true,
      enabled: true,
      model: 'test-model',
      today: { requests: 2, costUsd: 1.5 },
      month: { requests: 2, costUsd: 1.5 },
      topToday: [{ subject: 'user:abc', requests: 2, costUsd: 1.5 }],
    });
  });

  it('pause and resume the companion', async () => {
    const { app, guard } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const put = (enabled: unknown) =>
      app.request('/v1/admin/companion', { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) });
    expect(await (await put(false)).json()).toMatchObject({ enabled: false });
    expect(await guard.admit('user:1', 100)).toEqual({ reason: 'paused' });
    expect(await (await put(true)).json()).toMatchObject({ enabled: true });
    expect((await put('nope')).status).toBe(400);
  });

  it('list and remove reported replies', async () => {
    const { app, reports } = setup();
    const id = await reports.add('ref', { reason: 'harmful', note: '', question: 'Q', reply: 'A', signature: 's', model: 'm', locale: 'en' }, new Date(NOW));
    const listed = (await (await app.request('/v1/admin/companion/reports', { headers: auth })).json()) as { reports: Array<{ id: string; reply: string }> };
    expect(listed.reports).toEqual([expect.objectContaining({ id, reply: 'A', reason: 'harmful' })]);
    expect(listed.reports[0]).not.toHaveProperty('signature');
    expect((await app.request(`/v1/admin/companion/reports/${id}`, { method: 'DELETE', headers: auth })).status).toBe(204);
    expect((await app.request(`/v1/admin/companion/reports/${id}`, { method: 'DELETE', headers: auth })).status).toBe(404);
    expect((await app.request('/v1/admin/companion/reports')).status).toBe(401);
  });
});
