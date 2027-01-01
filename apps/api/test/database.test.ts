import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { databaseUsageStore } from '../src/companion/usage-store';
import { MIGRATIONS_FOLDER, openPostgres, type DatabaseHandle } from '../src/db/client';
import { user } from '../src/db/schema';
import { openTestDatabases, testDatabaseKind, type TestDatabases } from './support/database';

/**
 * The database layer itself (audit TEST-9). The first block runs on either
 * database; the second needs TEST_DATABASE_URL, because it is about the
 * production driver: several processes, pooled connections, a server that
 * closes connections.
 */
let dbs: TestDatabases;
let handle: DatabaseHandle;

beforeAll(async () => {
  dbs = await openTestDatabases();
}, 60_000);
afterAll(async () => {
  await dbs.dispose();
});
beforeEach(async () => {
  handle = await dbs.fresh();
});
afterEach(async () => {
  await handle.close();
});

const rows = async <T extends Record<string, unknown>>(h: DatabaseHandle, query: string) => (await h.db.execute<T>(query)).rows;
const journal = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, 'meta/_journal.json'), 'utf8')) as { entries: unknown[] };

describe('the test database', () => {
  it('is Postgres through node-postgres when TEST_DATABASE_URL is set, else PGlite', async () => {
    const [row] = await rows<{ db: string }>(handle, 'SELECT current_database() AS db');
    expect(handle.db.$client instanceof Pool).toBe(testDatabaseKind === 'postgres');
    expect(row?.db).toMatch(testDatabaseKind === 'postgres' ? /^astro_test_[0-9a-f]{12}$/ : /^postgres$/);
  });

  it('has every committed migration applied and starts each test empty', async () => {
    const [applied] = await rows<{ n: number }>(handle, 'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations');
    expect(applied?.n).toBe(journal.entries.length);
    expect(await handle.db.select().from(user)).toEqual([]);
    await handle.db.insert(user).values({ id: 'u1', name: 'Asha', email: 'asha@example.com' });
  });

  it('starts the next test empty again', async () => {
    expect(await handle.db.select().from(user)).toEqual([]);
  });
});

describe('companion usage counters in the database', () => {
  const day = { subject: 'app', period: 'd:2027-01-01' };
  const month = { subject: 'app', period: 'm:2027-01' };
  const delta = { requests: 1, inputTokens: 1_000, outputTokens: 2_000, cacheWriteTokens: 3, cacheReadTokens: 4, costMicroUsd: 150_000_000 };

  it('adds up exactly when two API processes record at the same time', async () => {
    const second = await dbs.another();
    try {
      const stores = [databaseUsageStore(handle.db), databaseUsageStore(second.db)];
      await Promise.all(
        Array.from({ length: 40 }, (_, i) =>
          stores[i % 2]!.record([day, month, { subject: `user:${i % 3}`, period: day.period }, { subject: `user:${i % 3}`, period: month.period }], delta),
        ),
      );
      const [d, m, u0] = await stores[0]!.totals([day, month, { subject: 'user:0', period: day.period }]);
      // 40 × 150 USD = 6e9 micro-USD: above 2^32, so int8 must come back as a number.
      const forty = { requests: 40, inputTokens: 40_000, outputTokens: 80_000, cacheWriteTokens: 120, cacheReadTokens: 160, costMicroUsd: 6_000_000_000 };
      expect(d).toEqual(forty);
      expect(m).toEqual(forty);
      expect(u0).toMatchObject({ requests: 14, costMicroUsd: 14 * 150_000_000 });
    } finally {
      await second.close();
    }
  });

  it('lists the heaviest subjects, prunes old days, forgets a subject and keeps settings', async () => {
    const store = databaseUsageStore(handle.db);
    const one = (costMicroUsd: number) => ({ ...delta, costMicroUsd });
    await store.record([{ subject: 'user:a', period: 'd:2026-12-31' }], one(5));
    await store.record([{ subject: 'user:b', period: 'd:2026-12-31' }], one(9));
    await store.record([{ subject: 'app', period: 'd:2026-12-31' }], one(14));
    await store.record(
      [
        { subject: 'user:a', period: 'd:2027-01-01' },
        { subject: 'user:a', period: 'm:2026-12' },
      ],
      one(1),
    );
    expect((await store.top('d:2026-12-31', 5)).map((r) => [r.subject, r.costMicroUsd])).toEqual([
      ['user:b', 9],
      ['user:a', 5],
    ]);

    await store.prune('2027-01-01');
    const [old, kept, monthRow] = await store.totals([
      { subject: 'user:b', period: 'd:2026-12-31' },
      { subject: 'user:a', period: 'd:2027-01-01' },
      { subject: 'user:a', period: 'm:2026-12' },
    ]);
    expect([old?.requests, kept?.requests, monthRow?.requests]).toEqual([0, 1, 1]);

    await store.forget('user:a');
    expect((await store.totals([{ subject: 'user:a', period: 'm:2026-12' }]))[0]?.requests).toBe(0);

    expect(await store.getSetting('companion.disabled')).toBeNull();
    await store.setSetting('companion.disabled', 'true');
    await store.setSetting('companion.disabled', 'false');
    expect(await store.getSetting('companion.disabled')).toBe('false');
  });
});

describe.skipIf(testDatabaseKind !== 'postgres')('Postgres in production (TEST_DATABASE_URL)', () => {
  it('several processes starting at once migrate a new database once', async () => {
    const url = await dbs.emptyDatabase();
    // Before the migration lock, all but one of these failed with 23505 (duplicate key in pg_class or pg_namespace).
    const started = await Promise.allSettled([1, 2, 3, 4].map(() => openPostgres(url)));
    const handles = started.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
    try {
      const outcome = started.map((s) => (s.status === 'fulfilled' ? 'ok' : String((s.reason as { cause?: { code?: string } }).cause?.code ?? s.reason)));
      expect(outcome).toEqual(['ok', 'ok', 'ok', 'ok']);
      const [applied] = await rows<{ n: number }>(handles[0]!, 'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations');
      expect(applied?.n).toBe(journal.entries.length);
      for (const h of handles) expect(await h.db.select().from(user)).toEqual([]);
    } finally {
      await Promise.all(handles.map((h) => h.close()));
    }
  });

  it('keeps running when the server closes an idle connection, and logs no message text', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await rows(handle, 'SELECT 1'); // leaves an idle connection in the pool
      // As a server restart or an idle timeout would: end every other session of this database.
      const killer = await dbs.another();
      const [ended] = await rows<{ n: number }>(
        killer,
        `WITH others AS MATERIALIZED (SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid())
         SELECT count(*)::int AS n FROM others WHERE pg_terminate_backend(pid)`,
      );
      await killer.close();
      expect(ended?.n).toBeGreaterThan(0);
      // Without a pool error listener this was an uncaught exception that ended the process.
      await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('[api] database connection lost', expect.any(String)));
      expect(JSON.stringify(logged.mock.calls)).not.toMatch(/terminat/i);
      const [again] = await rows<{ v: number }>(handle, 'SELECT 2 AS v');
      expect(again?.v).toBe(2);
    } finally {
      logged.mockRestore();
    }
  });
});
