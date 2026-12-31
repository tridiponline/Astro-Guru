import { and, desc, eq, inArray, like, lt, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { appSetting, companionUsage } from '../db/schema';

/**
 * Where the companion's usage counters and runtime switches live. Counters
 * hold token counts and cost only: no question, reply, place or birth data.
 *
 * A subject is `app` (everyone together), `user:<account id>` or
 * `addr:<keyed hash of the client address>`; a period is `d:YYYY-MM-DD` or
 * `m:YYYY-MM` (UTC).
 */
export interface UsageTotals {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  costMicroUsd: number;
}

export const ZERO_TOTALS: UsageTotals = {
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  costMicroUsd: 0,
};

export interface UsageKey {
  subject: string;
  period: string;
}

export interface UsageStore {
  totals(keys: readonly UsageKey[]): Promise<UsageTotals[]>;
  /** Adds `delta` to every key's row, creating rows as needed. */
  record(keys: readonly UsageKey[], delta: UsageTotals): Promise<void>;
  /** The heaviest subjects of a period (excluding `app`), by cost. */
  top(period: string, limit: number): Promise<Array<{ subject: string } & UsageTotals>>;
  /** Removes every row of a subject (account deletion). */
  forget(subject: string): Promise<void>;
  /** Removes day rows older than `beforeDay` (YYYY-MM-DD). */
  prune(beforeDay: string): Promise<void>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
}

const add = (a: UsageTotals, b: UsageTotals): UsageTotals => ({
  requests: a.requests + b.requests,
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  costMicroUsd: a.costMicroUsd + b.costMicroUsd,
});

/** Process memory only: for tests and single-process development. */
export function memoryUsageStore(): UsageStore {
  const rows = new Map<string, UsageTotals>();
  const settings = new Map<string, string>();
  const id = (k: UsageKey) => `${k.subject}\u0000${k.period}`;
  return {
    async totals(keys) {
      return keys.map((k) => rows.get(id(k)) ?? ZERO_TOTALS);
    },
    async record(keys, delta) {
      for (const k of keys) rows.set(id(k), add(rows.get(id(k)) ?? ZERO_TOTALS, delta));
    },
    async top(period, limit) {
      return [...rows.entries()]
        .map(([key, totals]) => {
          const [subject, p] = key.split('\u0000') as [string, string];
          return { subject, period: p, ...totals };
        })
        .filter((r) => r.period === period && r.subject !== 'app')
        .sort((a, b) => b.costMicroUsd - a.costMicroUsd)
        .slice(0, limit)
        .map(({ period: _p, ...r }) => r);
    },
    async forget(subject) {
      for (const key of rows.keys()) if (key.startsWith(`${subject}\u0000`)) rows.delete(key);
    },
    async prune(beforeDay) {
      for (const key of rows.keys()) {
        const period = key.split('\u0000')[1]!;
        if (period.startsWith('d:') && period.slice(2) < beforeDay) rows.delete(key);
      }
    },
    async getSetting(key) {
      return settings.get(key) ?? null;
    },
    async setSetting(key, value) {
      settings.set(key, value);
    },
  };
}

const n = (v: unknown) => Number(v ?? 0);

/** Postgres / PGlite: shared by every API process, survives restarts. */
export function databaseUsageStore(db: Database): UsageStore {
  const u = companionUsage;
  const toTotals = (r: typeof u.$inferSelect): UsageTotals => ({
    requests: n(r.requests),
    inputTokens: n(r.inputTokens),
    outputTokens: n(r.outputTokens),
    cacheWriteTokens: n(r.cacheWriteTokens),
    cacheReadTokens: n(r.cacheReadTokens),
    costMicroUsd: n(r.costMicroUsd),
  });
  return {
    async totals(keys) {
      if (keys.length === 0) return [];
      const subjects = [...new Set(keys.map((k) => k.subject))];
      const periods = [...new Set(keys.map((k) => k.period))];
      const found = await db
        .select()
        .from(u)
        .where(and(inArray(u.subject, subjects), inArray(u.period, periods)));
      return keys.map((k) => {
        const row = found.find((r) => r.subject === k.subject && r.period === k.period);
        return row ? toTotals(row) : ZERO_TOTALS;
      });
    },
    async record(keys, d) {
      if (keys.length === 0) return;
      // One statement, so concurrent requests on several processes add up exactly.
      await db
        .insert(u)
        .values(keys.map((k) => ({ subject: k.subject, period: k.period, ...d })))
        .onConflictDoUpdate({
          target: [u.subject, u.period],
          set: {
            requests: sql`${u.requests} + excluded.requests`,
            inputTokens: sql`${u.inputTokens} + excluded.input_tokens`,
            outputTokens: sql`${u.outputTokens} + excluded.output_tokens`,
            cacheWriteTokens: sql`${u.cacheWriteTokens} + excluded.cache_write_tokens`,
            cacheReadTokens: sql`${u.cacheReadTokens} + excluded.cache_read_tokens`,
            costMicroUsd: sql`${u.costMicroUsd} + excluded.cost_micro_usd`,
            updatedAt: sql`now()`,
          },
        });
    },
    async top(period, limit) {
      const found = await db
        .select()
        .from(u)
        .where(and(eq(u.period, period), sql`${u.subject} <> 'app'`))
        .orderBy(desc(u.costMicroUsd))
        .limit(limit);
      return found.map((r) => ({ subject: r.subject, ...toTotals(r) }));
    },
    async forget(subject) {
      await db.delete(u).where(eq(u.subject, subject));
    },
    async prune(beforeDay) {
      await db.delete(u).where(and(like(u.period, 'd:%'), lt(u.period, `d:${beforeDay}`)));
    },
    async getSetting(key) {
      const [row] = await db.select().from(appSetting).where(eq(appSetting.key, key));
      return row?.value ?? null;
    },
    async setSetting(key, value) {
      await db
        .insert(appSetting)
        .values({ key, value })
        .onConflictDoUpdate({ target: appSetting.key, set: { value, updatedAt: sql`now()` } });
    },
  };
}
