import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { eq, and } from 'drizzle-orm';
import { AppDataSchema } from '@astro-guru/domain';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import { user, userData } from '../db/schema';
import { zv } from '../http';

type Vars = { userId: string };

/**
 * Opt-in sync of the local-first app document.
 * - GET  /v1/me/data → { data, revision } or 404 when nothing is stored yet
 * - PUT  /v1/me/data with If-Match: <revision> (omit for the first upload)
 *        → 200 { revision } or 409 { data, revision } when another device
 *        wrote first; the client merges and retries.
 * - DELETE /v1/me → deletes the account and every stored row (cascade).
 */
export function meRoutes(db: Database, auth: Auth) {
  const r = new Hono<{ Variables: Vars }>();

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

  r.put('/data', zv('json', AppDataSchema), async (c) => {
    const userId = c.get('userId');
    const data = c.req.valid('json');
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

  r.delete('/', async (c) => {
    await db.delete(user).where(eq(user.id, c.get('userId')));
    return c.body(null, 204);
  });

  return r;
}
