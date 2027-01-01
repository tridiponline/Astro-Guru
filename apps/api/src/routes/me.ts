import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { eq, and } from 'drizzle-orm';
import { isAPIError } from 'better-auth/api';
import { z } from 'zod';
import { APP_DATA_VERSION, appDocument, parseAppDocument } from '@astro-guru/domain';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import { account, session, user, userData } from '../db/schema';
import { rateLimit, zv, type ClientVars } from '../http';

type Vars = ClientVars & { userId: string };

/** Deeper than any real document (the app's own nest about 6 levels). */
export const MAX_DOCUMENT_DEPTH = 32;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * Why Postgres could not store this JSON, or null. jsonb refuses U+0000 and
 * lone UTF-16 surrogates, in keys and values; very deep nesting is refused
 * before anything recursive (validation, serialization) runs on it. Iterative,
 * so it cannot overflow the stack itself.
 */
export function unstorableJson(root: unknown): string | null {
  const badText = (t: string) => (t.includes('\u0000') ? 'Text must not contain NUL characters' : LONE_SURROGATE.test(t) ? 'Text must be valid Unicode' : null);
  const stack: Array<[unknown, number]> = [[root, 0]];
  while (stack.length > 0) {
    const [value, depth] = stack.pop()!;
    if (typeof value === 'string') {
      const problem = badText(value);
      if (problem) return problem;
      continue;
    }
    if (typeof value !== 'object' || value === null) continue;
    if (depth >= MAX_DOCUMENT_DEPTH) return `The document is nested more than ${MAX_DOCUMENT_DEPTH} levels deep`;
    for (const [key, child] of Object.entries(value)) {
      const problem = badText(key);
      if (problem) return problem;
      stack.push([child, depth + 1]);
    }
  }
  return null;
}

export interface MeRouteOptions {
  /** Writes (uploads, deletion, export) per account per minute. */
  writesPerMinute?: number;
  /** Data about the account kept outside these tables (companion usage), for the export. */
  exportExtra?: (userId: string) => Promise<Record<string, unknown>>;
}

const DeleteBodySchema = z.object({ password: z.string().min(1).max(128).optional() }).strict();

/**
 * Opt-in sync of the local-first app document.
 * - GET  /v1/me/data → { data, revision } or 404 when nothing is stored yet
 * - PUT  /v1/me/data with If-Match: <revision> (omit for the first upload)
 *        → 200 { revision } or 409 { data, revision } when another device
 *        wrote first; the client merges and retries. 422 document_too_new
 *        when the document needs a newer server (its minReaderVersion).
 * - GET  /v1/me/export → everything the server holds about the account, as a JSON download
 * - DELETE /v1/me with { password } (or a session younger than Better Auth's
 *        freshAge) → deletes the account and every stored row (cascade), then
 *        the clean-up hook configured in createAuth. 403 reauth_required when
 *        the password is wrong or missing on an older session.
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

  r.put('/data', writes, zv('json', z.unknown()), async (c) => {
    const userId = c.get('userId');
    // Same rules as the apps (see AppDataSchema, "Compatibility"): older
    // documents are upgraded, newer ones keep the fields this server does not
    // know, and one this server must not open is refused with its own code so
    // the app can say that the server needs updating.
    const body = c.req.valid('json');
    const unstorable = unstorableJson(body);
    if (unstorable) throw new HTTPException(400, { message: unstorable });
    const parsed = parseAppDocument(body);
    if (!parsed.ok && parsed.reason === 'too-new') {
      return c.json(
        { error: 'document_too_new', message: `This document needs a server that reads version ${parsed.minReaderVersion}; this one reads up to ${APP_DATA_VERSION}` },
        422,
      );
    }
    if (!parsed.ok) return c.json({ error: 'invalid_request', message: 'Invalid request', issues: parsed.issues }, 400);
    const data = appDocument(parsed.data, parsed.extras);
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

  r.get('/export', writes, async (c) => {
    const userId = c.get('userId');
    const [u] = await db.select().from(user).where(eq(user.id, userId));
    if (!u) throw new HTTPException(401, { message: 'Sign in required' });
    const sessions = await db.select().from(session).where(eq(session.userId, userId));
    const accounts = await db.select().from(account).where(eq(account.userId, userId));
    const [data] = await db.select().from(userData).where(eq(userData.userId, userId));
    const body = {
      exportedAt: new Date().toISOString(),
      account: { id: u.id, name: u.name, email: u.email, emailVerified: u.emailVerified, createdAt: u.createdAt, updatedAt: u.updatedAt },
      // Session tokens and password hashes are credentials, not data about the person: never exported.
      signIns: accounts.map((a) => ({ method: a.providerId, createdAt: a.createdAt })),
      sessions: sessions.map((s) => ({ createdAt: s.createdAt, expiresAt: s.expiresAt, ipAddress: s.ipAddress, userAgent: s.userAgent })),
      syncedData: data ? { revision: data.revision, updatedAt: data.updatedAt, data: data.data } : null,
      ...(opts.exportExtra ? await opts.exportExtra(userId) : {}),
    };
    c.header('Cache-Control', 'no-store');
    c.header('Content-Disposition', 'attachment; filename="astro-guru-account.json"');
    return c.json(body);
  });

  r.delete('/', writes, async (c) => {
    const raw = c.req.header('content-type')?.includes('application/json') ? await c.req.json().catch(() => null) : {};
    const parsed = DeleteBodySchema.safeParse(raw ?? {});
    if (!parsed.success) throw new HTTPException(400, { message: 'Expected { "password": "…" }' });
    try {
      const res = await auth.api.deleteUser({ body: parsed.data, headers: c.req.raw.headers, asResponse: true });
      if (res.ok) {
        // Pass on Better Auth's expired session cookie.
        const out = c.body(null, 204);
        for (const cookie of res.headers.getSetCookie()) out.headers.append('Set-Cookie', cookie);
        return out;
      }
      return deleteRefused(c, ((await res.json().catch(() => ({}))) as { code?: string }).code);
    } catch (err) {
      if (isAPIError(err)) return deleteRefused(c, (err.body as { code?: string } | undefined)?.code);
      throw err;
    }
  });

  return r;
}

function deleteRefused(c: import('hono').Context, code: string | undefined) {
  if (code === 'INVALID_PASSWORD' || code === 'SESSION_EXPIRED') {
    return c.json(
      { error: 'reauth_required', message: code === 'INVALID_PASSWORD' ? 'The password is not correct' : 'Enter your password to delete the account' },
      403,
    );
  }
  throw new HTTPException(400, { message: 'The account could not be deleted' });
}
