import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { describeError } from '../http';
import { schema } from './schema';

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

export type Database = ReturnType<typeof drizzlePglite<typeof schema>> | ReturnType<typeof drizzlePg<typeof schema>>;

export interface DatabaseHandle {
  db: Database;
  close(): Promise<void>;
}

/** PGlite (in-memory or a data directory) for local dev and tests. */
export async function openPglite(dataDir?: string, client?: PGlite): Promise<DatabaseHandle> {
  const pg = client ?? new PGlite(dataDir);
  const db = drizzlePglite({ client: pg, schema });
  await migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return { db, close: () => pg.close() };
}

/**
 * Identifies this app's migration lock among other advisory locks on the
 * same database. Any fixed number works; every process must use the same one.
 */
export const MIGRATION_LOCK_ID = 726_451_902;

/**
 * Postgres (production). Migrations run at startup and are idempotent.
 *
 * - Several processes may start at once (replicas, a rolling deploy). Drizzle's
 *   migrator takes no lock, so on a new database or with a pending migration
 *   all but one of them failed with a duplicate-key error (audit TEST-9). Each
 *   process now migrates while holding a session advisory lock, so they take
 *   turns and the later ones find nothing to do. The lock needs a session
 *   connection, so DATABASE_URL must not go through a transaction-mode pooler.
 * - When the server closes an idle connection (restart, failover, idle
 *   timeout), the pool emits 'error'. Without a listener Node ends the
 *   process. The pool already drops that connection and opens a new one for
 *   the next query, so the error is only logged.
 */
export async function openPostgres(connectionString: string): Promise<DatabaseHandle> {
  const pool = new Pool({ connectionString });
  // Database errors can quote query parameters, so only the name and SQLSTATE are logged.
  pool.on('error', (err) => console.error('[api] database connection lost', describeError(err)));
  try {
    await migrateWithLock(pool);
  } catch (err) {
    await pool.end();
    throw err;
  }
  return { db: drizzlePg({ client: pool, schema }), close: () => pool.end() };
}

async function migrateWithLock(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    // On the locked connection itself, so the migration cannot wait for a free pool slot.
    await migratePg(drizzlePg({ client, schema }), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    // Closing the connection ends the session and with it the lock, even
    // after a failed migration or a broken connection.
    client.release(true);
  }
}
