import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { checkMigrations } from '../scripts/check-migrations';
import { MIGRATIONS_FOLDER } from '../src/db/client';
import * as schema from '../src/db/schema';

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
    const dir = mkdtempSync(join(tmpdir(), 'astro-guru-drift-'));
    try {
      cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
      const sqlFile = join(dir, '0001_companion_controls.sql');
      const edited = readFileSync(sqlFile, 'utf8')
        .replace(`"model" text DEFAULT '' NOT NULL`, `"model" text`)
        .replace(
          `"companion_report_subject_idx" ON "companion_report" USING btree ("subject")`,
          `"companion_report_subject_idx" ON "companion_report" USING btree ("reason")`,
        );
      writeFileSync(sqlFile, edited);
      writeFileSync(join(dir, '0002_by_hand.sql'), 'ALTER TABLE "user" ADD COLUMN "nickname" text;');
      const journalFile = join(dir, 'meta/_journal.json');
      const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as { entries: Array<{ when: number }> };
      journal.entries[1]!.when = journal.entries[0]!.when - 1;
      writeFileSync(journalFile, JSON.stringify(journal));

      const { problems } = await checkMigrations({ migrationsFolder: dir });
      expect(problems).toHaveLength(3);
      expect(problems[0]).toMatch(/0001_companion_controls is not dated after 0000_init/);
      expect(problems[1]).toBe('0002_by_hand.sql is not in meta/_journal.json, so it never runs');
      // The snapshots still match schema.ts: only the database comparison sees the edited SQL.
      const lines = problems[2]!.split('\n');
      expect(lines).toContain('  only from the migrations: column public.companion_report.model text');
      expect(lines).toContain(`  only from schema.ts:      column public.companion_report.model text not null default ''::text`);
      expect(lines.filter((l) => l.includes('companion_report_subject_idx'))).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
