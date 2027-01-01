import { randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
import { openPglite, openPostgres, type DatabaseHandle } from '../../src/db/client';

/**
 * The database behind the API tests (audit TEST-9).
 *
 * - Default: PGlite in memory, migrated once per test file and cloned for
 *   each test, so `npm test` needs no server.
 * - With TEST_DATABASE_URL set: a real Postgres server through openPostgres,
 *   the production path (node-postgres pool, migrations at startup). Each
 *   test file gets its own database, created on that server and dropped at
 *   the end; each test starts with empty tables. The URL must name a
 *   database the user can connect to and a role that may create databases,
 *   e.g. postgres://postgres@127.0.0.1:5432/postgres.
 */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL || undefined;
export const testDatabaseKind: 'postgres' | 'pglite' = testDatabaseUrl ? 'postgres' : 'pglite';

export interface TestDatabases {
  readonly kind: 'postgres' | 'pglite';
  /** A migrated database with empty tables, for one test. The test closes it. */
  fresh(): Promise<DatabaseHandle>;
  /**
   * A second connection to the database of the last `fresh()` handle, as a
   * second API process would have (Postgres: its own pool). PGlite has one
   * connection, so there it shares the client and its close does nothing.
   */
  another(): Promise<DatabaseHandle>;
  /**
   * Postgres only: the URL of a new database with no tables, as a first
   * deployment finds it. Dropped by dispose().
   */
  emptyDatabase(): Promise<string>;
  /** Drops this file's databases (Postgres) or closes the template (PGlite). */
  dispose(): Promise<void>;
}

/** Call once per test file, in beforeAll. */
export function openTestDatabases(): Promise<TestDatabases> {
  return testDatabaseUrl ? openPostgresDatabases(testDatabaseUrl) : openPgliteDatabases();
}

async function openPgliteDatabases(): Promise<TestDatabases> {
  const template = new PGlite();
  await openPglite(undefined, template); // migrate once
  let current: PGlite | null = null;
  return {
    kind: 'pglite',
    async fresh() {
      // clone() is typed as the interface but returns a PGlite instance.
      current = (await template.clone()) as PGlite;
      return openPglite(undefined, current);
    },
    async another() {
      if (!current) throw new Error('call fresh() first');
      const shared = await openPglite(undefined, current);
      return { db: shared.db, close: async () => {} };
    },
    emptyDatabase: () => Promise.reject(new Error('emptyDatabase() needs TEST_DATABASE_URL (Postgres)')),
    dispose: () => template.close(),
  };
}

async function openPostgresDatabases(serverUrl: string): Promise<TestDatabases> {
  const created: string[] = [];
  const createDatabase = async () => {
    const name = `astro_test_${randomBytes(6).toString('hex')}`;
    await admin(serverUrl, `CREATE DATABASE "${name}"`);
    created.push(name);
    const url = new URL(serverUrl);
    url.pathname = `/${name}`;
    return url.toString();
  };

  const dispose = async () => {
    for (const name of created.splice(0)) await admin(serverUrl, `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  };

  const fileUrl = await createDatabase();
  let tables: string[];
  try {
    // Migrate once here, as the server does at startup; fresh() migrates
    // again (a no-op), as every restart does.
    const first = await openPostgres(fileUrl);
    tables = (await first.db.execute<{ name: string }>(APP_TABLES)).rows.map((r) => r.name);
    await first.close();
  } catch (err) {
    await dispose();
    throw err;
  }

  return {
    kind: 'postgres',
    async fresh() {
      const handle = await openPostgres(fileUrl);
      if (tables.length > 0) await handle.db.execute(`TRUNCATE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
      return handle;
    },
    another: () => openPostgres(fileUrl),
    emptyDatabase: createDatabase,
    dispose,
  };
}

/** Every table the migrations created, except drizzle's own bookkeeping. */
const APP_TABLES = `SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema', 'drizzle') ORDER BY 1`;

async function admin(serverUrl: string, statement: string) {
  const client = new Client({ connectionString: serverUrl });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}
