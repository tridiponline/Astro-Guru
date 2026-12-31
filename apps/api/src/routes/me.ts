import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { eq, and } from 'drizzle-orm';
import { AppDataSchema } from '@astro-guru/domain';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import { user, userData } from '../db/schema';
import { describeError, rateLimit, zv, type ClientVars } from '../http';

type Vars = ClientVars & { userId: string };

export interface MeRouteOptions {
  /** Removes data kept outside the cascade (usage counters) when an account is deleted. */
  onDelete?: (userId: string) => Promise<void>;
  /** Writes (uploads, deletion) per account per minute. */
  writesPerMinute?: number;
}

/**
 * Opt-in sync of the local-first app document.
 * - GET  /v1/me/data → { data, revision } or 404 when nothing is stored yet
 * - PUT  /v1/me/data with If-Match: <revision> (omit for the first upload)
 *        → 200 { revision } or 409 { data, revision } when another device
 *        wrote first; the client merges and retries.
 * - DELETE /v1/me → deletes the account and every stored row (cascade).
 */
export function meRoutes(db: Database, auth: Auth, opts: MeRouteOptions = {}) {
  const r = new Hono<{ Variables: Vars }>();
  const writes = rateLimit({ windowMs: 60_000, max: opts.writesPerMinute ?? 30, key: (c) => `me:${c.get('userId') as string}` });

  r.use(async (c, next) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) throw new HTTPException(401, { message: 'Sign in required' });
    c.set('userId', s.user.id);
    await next();
  });

  r.get('/data', async (c) => {
    const rows = await db.select().from(userData).where(eq(userData.userId, c.get('userId')));
    const row = rows[0];
    if (!row) throw new HTTPException(404, { message: 'No synced data yet' });
    c.header('ETag', `"${row.revision}"`);
    c.header('Cache-Control', 'no-store');
    return c.json({ data: row.data, revision: row.revision, updatedAt: row.updatedAt.toISOString() });
  });

  r.put('/data', writes, zv('json', AppDataSchema), async (c) => {
    const userId = c.get('userId');
    const data = c.req.valid('json');
    // Postgres cannot store U+0000 in JSON; reject it as bad input rather than failing with 500.
    if (JSON.stringify(data).includes('\\u0000')) throw new HTTPException(400, { message: 'Text must not contain NUL characters' });
    const ifMatch = c.req.header('If-Match')?.replace(/"/g, '');
    const expected = ifMatch === undefined ? null : Number(ifMatch);
    if (expected !== null && !Number.isInteger(expected)) throw new HTTPException(400, { message: 'If-Match must be a revision number' });

    if (expected === null) {
      const inserted = await db.insert(userData).values({ userId, data, revision: 1 }).onConflictDoNothing().returning();
      if (inserted[0]) {
        c.header('ETag', '"1"');
        return c.json({ revision: 1 });
      }
    } else {
      const updated = await db
        .update(userData)
        .set({ data, revision: expected + 1 })
        .where(and(eq(userData.userId, userId), eq(userData.revision, expected)))
        .returning();
      if (updated[0]) {
        c.header('ETag', `"${updated[0].revision}"`);
        return c.json({ revision: updated[0].revision });
      }
    }
    const current = (await db.select().from(userData).where(eq(userData.userId, userId)))[0];
    return c.json({ error: 'conflict', message: 'The data changed on another device', data: current?.data ?? null, revision: current?.revision ?? 0 }, 409);
  });

  r.delete('/', writes, async (c) => {
    const userId = c.get('userId');
    await db.delete(user).where(eq(user.id, userId));
    try {
      await opts.onDelete?.(userId);
    } catch (err) {
      // The account is gone; leftover counters hold no personal data and are pruned later.
      console.error('[api] account cleanup incomplete', describeError(err));
    }
    return c.body(null, 204);
  });

  return r;
}
