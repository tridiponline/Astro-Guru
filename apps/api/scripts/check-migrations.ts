import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { MIGRATIONS_FOLDER } from '../src/db/client';
import * as schemaModule from '../src/db/schema';

/**
 * Migration drift check (audit TEST-9): fails when src/db/schema.ts and the
 * committed migrations in drizzle/ disagree.
 *
 * 1. The journal: entries in order, dated in order (drizzle's migrator skips
 *    a migration dated before the last one applied), one SQL file and one
 *    snapshot each, snapshots chained by prevId, no SQL file left out.
 * 2. schema.ts against the last snapshot: `drizzle-kit generate` would
 *    write nothing. This is what catches a schema change without a migration.
 * 3. The committed SQL, applied to an empty database, against schema.ts
 *    created from scratch on another: same schemas, tables, columns, types,
 *    defaults, constraints, indexes, enums, sequences and views. This catches
 *    SQL edited by hand without its snapshot. Migrations that fail to apply
 *    (a missing file, SQL that does not run) are reported as a problem too.
 *
 * Both databases are in-memory PGlite, so the check needs no server.
 * Run: npm run db:check -w @astro-guru/api (exit code 1 on drift).
 */
export interface DriftOptions {
  /** Default: the exports of src/db/schema.ts. */
  schema?: Record<string, unknown>;
  /** Default: apps/api/drizzle. */
  migrationsFolder?: string;
}

export interface DriftReport {
  migrations: number;
  problems: string[];
}

type Snapshot = Record<string, unknown> & { id: string; prevId: string };
interface Journal {
  entries: Array<{ idx: number; when: number; tag: string }>;
}

const FIRST_PREV_ID = '00000000-0000-0000-0000-000000000000';
const FIX = 'After changing src/db/schema.ts, run `npm run db:generate -w @astro-guru/api` and commit the new files in apps/api/drizzle.';

export async function checkMigrations(opts: DriftOptions = {}): Promise<DriftReport> {
  const folder = opts.migrationsFolder ?? MIGRATIONS_FOLDER;
  const problems: string[] = [];
  const journal = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf8')) as Journal;

  // 1. Journal, files and snapshot chain.
  const snapshots: Array<Snapshot & { tag: string }> = [];
  journal.entries.forEach((e, i) => {
    const prev = journal.entries[i - 1];
    if (e.idx !== i) problems.push(`meta/_journal.json: entry ${i} (${e.tag}) has idx ${e.idx}`);
    if (prev && !(e.when > prev.when)) {
      problems.push(`meta/_journal.json: ${e.tag} is not dated after ${prev.tag}; drizzle's migrator would skip it on a database that has ${prev.tag}`);
    }
    if (!existsSync(join(folder, `${e.tag}.sql`))) problems.push(`${e.tag}.sql is missing`);
    const snapshotFile = join(folder, 'meta', `${e.tag.split('_')[0]}_snapshot.json`);
    if (!existsSync(snapshotFile)) {
      problems.push(`meta/${e.tag.split('_')[0]}_snapshot.json is missing`);
      return;
    }
    const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8')) as Snapshot;
    const expectedPrev = snapshots.at(-1)?.id ?? FIRST_PREV_ID;
    if (snapshot.prevId !== expectedPrev) {
      problems.push(`meta snapshot of ${e.tag} follows ${snapshot.prevId}, not the previous snapshot ${expectedPrev} (two branches added migrations?)`);
    }
    snapshots.push({ ...snapshot, tag: e.tag });
  });
  const listed = new Set(journal.entries.map((e) => `${e.tag}.sql`));
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.sql') && !listed.has(f))) {
    problems.push(`${file} is not in meta/_journal.json, so it never runs`);
  }

  // 2. schema.ts against the last snapshot.
  const current = plain(generateDrizzleJson(opts.schema ?? (schemaModule as Record<string, unknown>))) as Snapshot;
  const last = snapshots.at(-1);
  if (last) {
    const { tag, ...snapshot } = last;
    const differences = diff(withoutIds(snapshot), withoutIds(current), '');
    if (differences.length > 0) {
      problems.push(`src/db/schema.ts differs from the last migration snapshot (${tag}):\n${indent(differences)}\n  ${FIX}`);
    }
  } else {
    problems.push(`no migrations in ${folder}. ${FIX}`);
  }

  // 3. The database the committed SQL builds against the one schema.ts describes.
  const fromMigrations = new PGlite();
  const fromSchema = new PGlite();
  try {
    try {
      await migrate(drizzle({ client: fromMigrations }), { migrationsFolder: folder });
    } catch (err) {
      // A missing file or SQL that does not run: report it with the rest instead of stopping.
      // Drizzle wraps database errors ("Failed query: ..."); the reason is the cause.
      const reason = err instanceof Error && err.cause instanceof Error ? err.cause : err;
      problems.push(`the committed migrations fail on an empty database: ${(reason instanceof Error ? reason.message : String(reason)).split('\n')[0]}`);
      return { migrations: journal.entries.length, problems };
    }
    for (const statement of await generateMigration(plain(generateDrizzleJson({})) as never, current as never)) {
      await fromSchema.exec(statement);
    }
    const [a, b] = await Promise.all([catalog(fromMigrations), catalog(fromSchema)]);
    const onlyMigrations = [...a].filter((x) => !b.has(x));
    const onlySchema = [...b].filter((x) => !a.has(x));
    if (onlyMigrations.length + onlySchema.length > 0) {
      problems.push(
        [
          'the committed migrations build a different database from src/db/schema.ts:',
          ...onlyMigrations.map((x) => `  only from the migrations: ${x}`),
          ...onlySchema.map((x) => `  only from schema.ts:      ${x}`),
          `  If a migration was edited by hand, change schema.ts to match and regenerate. ${FIX}`,
        ].join('\n'),
      );
    }
  } finally {
    await Promise.all([fromMigrations.close(), fromSchema.close()]);
  }

  return { migrations: journal.entries.length, problems };
}

/**
 * One line per schema object, in a form that does not depend on how it was
 * created (column order, ALTER vs CREATE). Drizzle's own bookkeeping schema
 * is left out.
 */
async function catalog(pg: PGlite): Promise<Set<string>> {
  const own = `NOT IN ('pg_catalog', 'information_schema', 'pg_toast', 'drizzle')`;
  const queries = [
    `SELECT 'schema ' || nspname AS line FROM pg_namespace WHERE nspname ${own} AND nspname NOT LIKE 'pg\\_%'`,
    `SELECT 'column ' || n.nspname || '.' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
        || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END
        || CASE WHEN a.attidentity <> '' THEN ' identity ' || a.attidentity::text ELSE '' END
        || CASE WHEN a.attgenerated <> '' THEN ' generated' ELSE '' END
        || COALESCE(' default ' || pg_get_expr(d.adbin, d.adrelid), '') AS line
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE n.nspname ${own} AND c.relkind IN ('r', 'p', 'v', 'm') AND a.attnum > 0 AND NOT a.attisdropped`,
    `SELECT 'constraint ' || n.nspname || '.' || c.relname || ' ' || k.conname || ' ' || pg_get_constraintdef(k.oid) AS line
       FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname ${own}`,
    `SELECT 'index ' || indexdef AS line FROM pg_indexes WHERE schemaname ${own}`,
    `SELECT 'enum ' || n.nspname || '.' || t.typname || ' ' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS line
       FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname ${own} GROUP BY n.nspname, t.typname`,
    `SELECT 'sequence ' || schemaname || '.' || sequencename || ' ' || data_type || ' ' || start_value || ' ' || increment_by AS line FROM pg_sequences WHERE schemaname ${own}`,
    `SELECT 'view ' || schemaname || '.' || viewname || ' ' || definition AS line FROM pg_views WHERE schemaname ${own}`,
  ];
  const lines = new Set<string>();
  for (const q of queries) for (const r of (await pg.query<{ line: string }>(q)).rows) lines.add(r.line);
  return lines;
}

/** As drizzle-kit writes it to disk (drops undefined properties). */
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v));
const withoutIds = ({ id: _id, prevId: _prevId, ...rest }: Snapshot) => rest;
const indent = (lines: string[]) => lines.map((l) => `  ${l}`).join('\n');

function diff(committed: unknown, current: unknown, path: string, out: string[] = []): string[] {
  if (isDeepStrictEqual(committed, current) || out.length >= 20) return out;
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (isObject(committed) && isObject(current)) {
    for (const key of new Set([...Object.keys(committed), ...Object.keys(current)])) diff(committed[key], current[key], path ? `${path}.${key}` : key, out);
  } else if (committed === undefined) {
    out.push(`${path}: only in schema.ts`);
  } else if (current === undefined) {
    out.push(`${path}: only in the migrations`);
  } else {
    out.push(`${path}: migrations ${JSON.stringify(committed)}, schema.ts ${JSON.stringify(current)}`);
  }
  return out;
}

const invokedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const report = await checkMigrations();
  if (report.problems.length > 0) {
    console.error(`Migration drift (${report.problems.length}):\n\n${report.problems.join('\n\n')}`);
    process.exitCode = 1;
  } else {
    console.info(`No migration drift: src/db/schema.ts matches ${report.migrations} committed migrations.`);
  }
}
