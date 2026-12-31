import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { CompanionGuard } from '../companion/guard';
import { dayPeriod, monthPeriod } from '../companion/guard';
import type { ReportStore } from '../companion/reports';
import type { UsageStore } from '../companion/usage-store';
import { zv } from '../http';

/**
 * Operator endpoints, mounted only when ADMIN_TOKEN is set. Authenticated by
 * `Authorization: Bearer <ADMIN_TOKEN>`; there is no admin user interface.
 *
 * - GET /v1/admin/companion → switch state, limits, today's and this month's
 *   totals, requests in flight and the heaviest subjects (account ids or
 *   hashed addresses, with counts only — never content).
 * - PUT /v1/admin/companion {"enabled": false} → emergency stop (and back on).
 * - GET /v1/admin/companion/reports?limit=50 → reported replies, newest first.
 * - DELETE /v1/admin/companion/reports/:id → removes a reviewed report.
 */

const digest = (s: string) => createHash('sha256').update(s).digest();

export function adminRoutes(opts: { token: string; guard: CompanionGuard | null; store: UsageStore; reports?: ReportStore | null; now?: () => number }) {
  if (opts.token.length < 32) throw new Error('ADMIN_TOKEN must be at least 32 characters');
  const expected = digest(opts.token);
  const now = opts.now ?? Date.now;
  const r = new Hono();

  r.use(async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const given = header.startsWith('Bearer ') ? header.slice(7) : '';
    // Compares fixed-length digests, so timing reveals nothing about the token.
    if (!given || !timingSafeEqual(digest(given), expected)) throw new HTTPException(401, { message: 'Unauthorized' });
    c.header('Cache-Control', 'no-store');
    await next();
  });

  r.get('/companion', async (c) => {
    if (!opts.guard) return c.json({ configured: false });
    const t = now();
    const [status, topToday, topMonth] = await Promise.all([
      opts.guard.status(),
      opts.store.top(dayPeriod(t), 10),
      opts.store.top(monthPeriod(t), 10),
    ]);
    const usd = (micro: number) => Math.round(micro) / 1e6;
    return c.json({
      configured: true,
      ...status,
      today: { ...status.today, costUsd: usd(status.today.costMicroUsd) },
      month: { ...status.month, costUsd: usd(status.month.costMicroUsd) },
      topToday: topToday.map((s) => ({ ...s, costUsd: usd(s.costMicroUsd) })),
      topMonth: topMonth.map((s) => ({ ...s, costUsd: usd(s.costMicroUsd) })),
    });
  });

  r.put('/companion', zv('json', z.object({ enabled: z.boolean() })), async (c) => {
    if (!opts.guard) throw new HTTPException(409, { message: 'The companion is not configured' });
    const { enabled } = c.req.valid('json');
    await opts.guard.setEnabled(enabled);
    console.warn(`[api] admin: companion ${enabled ? 'enabled' : 'paused'}`);
    return c.json(await opts.guard.status());
  });

  r.get('/companion/reports', zv('query', z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) })), async (c) => {
    if (!opts.reports) return c.json({ reports: [] });
    return c.json({ reports: await opts.reports.list(c.req.valid('query').limit) });
  });

  r.delete('/companion/reports/:id', async (c) => {
    if (!opts.reports || !(await opts.reports.remove(c.req.param('id')))) throw new HTTPException(404, { message: 'No such report' });
    return c.body(null, 204);
  });

  return r;
}
