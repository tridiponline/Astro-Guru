import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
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

/** Postgres (production). Migrations run at startup and are idempotent. */
export async function openPostgres(connectionString: string): Promise<DatabaseHandle> {
  const pool = new Pool({ connectionString });
  const db = drizzlePg({ client: pool, schema });
  await migratePg(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return { db, close: () => pool.end() };
}
