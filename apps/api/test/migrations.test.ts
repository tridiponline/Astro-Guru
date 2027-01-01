import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { checkMigrations } from '../scripts/check-migrations';
import { MIGRATIONS_FOLDER } from '../src/db/client';
import * as schema from '../src/db/schema';

interface Journal {
  entries: Array<{ idx: number; when: number; tag: string }>;
}
interface Snapshot {
  id: string;
  prevId: string;
}

/** Runs the check on a copy of drizzle/ that `edit` changes first. */
async function checkCopy(edit: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'astro-guru-drift-'));
  try {
    cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
    edit(dir);
    return await checkMigrations({ migrationsFolder: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function editJson<T>(file: string, change: (value: T) => void) {
  const value = JSON.parse(readFileSync(file, 'utf8')) as T;
  change(value);
  writeFileSync(file, JSON.stringify(value));
}

/** The migration drift check (`npm run db:check`, audit TEST-9) and the kinds of drift it must catch. */
describe('migration drift check', () => {
  it('finds none between src/db/schema.ts and the committed migrations', async () => {
    const report = await checkMigrations();
    expect(report.problems).toEqual([]);
    expect(report.migrations).toBeGreaterThanOrEqual(2);
  });

  it('reports a schema change that has no migration', async () => {
    const changed = { ...schema, deviceLog: pgTable('device_log', { id: text('id').primaryKey() }) };
    const { problems } = await checkMigrations({ schema: changed });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^src\/db\/schema\.ts differs from the last migration snapshot[^]*tables\.public\.device_log: only in schema\.ts/);
    expect(problems[1]).toMatch(/only from schema\.ts: +column public\.device_log\.id text not null/);
  });

  it('reports SQL edited by hand, a file missing from the journal and a migration dated out of order', async () => {
    const { problems } = await checkCopy((dir) => {
      const sqlFile = join(dir, '0001_companion_controls.sql');
      const edited = readFileSync(sqlFile, 'utf8')
        .replace(`"model" text DEFAULT '' NOT NULL`, `"model" text`)
        .replace(
          `"companion_report_subject_idx" ON "companion_report" USING btree ("subject")`,
          `"companion_report_subject_idx" ON "companion_report" USING btree ("reason")`,
        );
      writeFileSync(sqlFile, edited);
      writeFileSync(join(dir, '0002_by_hand.sql'), 'ALTER TABLE "user" ADD COLUMN "nickname" text;');
      editJson<Journal>(join(dir, 'meta/_journal.json'), (journal) => {
        journal.entries[1]!.when = journal.entries[0]!.when - 1;
      });
    });
    expect(problems).toHaveLength(3);
    expect(problems[0]).toMatch(/0001_companion_controls is not dated after 0000_init/);
    expect(problems[1]).toBe('0002_by_hand.sql is not in meta/_journal.json, so it never runs');
    // The snapshots still match schema.ts: only the database comparison sees the edited SQL.
    const lines = problems[2]!.split('\n');
    expect(lines).toContain('  only from the migrations: column public.companion_report.model text');
    expect(lines).toContain(`  only from schema.ts:      column public.companion_report.model text not null default ''::text`);
    expect(lines.filter((l) => l.includes('companion_report_subject_idx'))).toHaveLength(2);
  });

  it('reports a broken snapshot chain (two branches each added a migration) and a journal idx out of place', async () => {
    const first = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, 'meta/0000_snapshot.json'), 'utf8')) as Snapshot;
    const otherBranch = '6f1d2c3b-4a59-4e68-9b7a-0c1d2e3f4a5b';
    const { problems } = await checkCopy((dir) => {
      editJson<Snapshot>(join(dir, 'meta/0001_snapshot.json'), (snapshot) => {
        snapshot.prevId = otherBranch;
      });
      editJson<Journal>(join(dir, 'meta/_journal.json'), (journal) => {
        journal.entries[1]!.idx = 2;
      });
    });
    expect(problems).toEqual([
      'meta/_journal.json: entry 1 (0001_companion_controls) has idx 2',
      `meta snapshot of 0001_companion_controls follows ${otherBranch}, not the previous snapshot ${first.id} (two branches added migrations?)`,
    ]);
  });

  it('reports a missing snapshot, and compares schema.ts with the last snapshot that exists', async () => {
    const { problems } = await checkCopy((dir) => rmSync(join(dir, 'meta/0001_snapshot.json')));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toBe('meta/0001_snapshot.json is missing');
    expect(problems[1]).toMatch(/^src\/db\/schema\.ts differs from the last migration snapshot \(0000_init\):\n[^]*tables\.public\.companion_report: only in schema\.ts/);
  });

  it('reports a missing SQL file instead of stopping at the migration that needs it', async () => {
    const { problems } = await checkCopy((dir) => rmSync(join(dir, '0001_companion_controls.sql')));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toBe('0001_companion_controls.sql is missing');
    expect(problems[1]).toMatch(/^the committed migrations fail on an empty database: No file .*0001_companion_controls\.sql found/);
  });
});
