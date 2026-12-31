import { costMicroUsd, estimateInputTokens, UNKNOWN_MODEL_PRICE, type BilledUsage, type ModelPrice, type TokenUsage } from '@astro-guru/ai';
import { ZERO_TOTALS, type UsageKey, type UsageStore, type UsageTotals } from './usage-store';

/**
 * Spending and abuse controls for the AI companion. Every request is admitted
 * (or refused) before the provider is called:
 *
 * - an emergency switch (environment or admin endpoint) pauses the companion;
 * - app-wide caps in US dollars per UTC day and month cover everyone;
 * - per-person token budgets per UTC day and month;
 * - concurrency caps, app-wide and per person;
 * - a temporary block for a subject that keeps sending rejected requests.
 *
 * An admitted request reserves its worst case (prompt estimate plus the full
 * output allowance) until it finishes, so concurrent requests cannot overshoot
 * a cap. When it finishes, the provider's reported usage is recorded; a reply
 * that ends without a usage report is charged its worst case, because the
 * provider may bill tokens the server never saw.
 *
 * Reservations and blocks live in this process; recorded usage lives in the
 * store, which a Postgres deployment shares between processes. With P
 * processes the caps can be exceeded by at most P × maxConcurrent worst-case
 * requests.
 */

export interface SpendLimits {
  /** Everyone together, in US dollars. 0 disables the companion. */
  appDailyUsd: number;
  appMonthlyUsd: number;
  /** Per person: input + cache-write + output tokens (cache reads are not counted). */
  userDailyTokens: number;
  userMonthlyTokens: number;
  maxConcurrent: number;
  maxConcurrentPerUser: number;
  /** Rejected requests (bad input, limits) a subject may send in 10 minutes before a 1-hour block. */
  strikesBeforeBlock: number;
}

export const DEFAULT_SPEND_LIMITS: SpendLimits = {
  appDailyUsd: 5,
  appMonthlyUsd: 50,
  userDailyTokens: 100_000,
  userMonthlyTokens: 1_000_000,
  maxConcurrent: 4,
  maxConcurrentPerUser: 1,
  strikesBeforeBlock: 30,
};

export type Refusal =
  | { reason: 'paused' }
  | { reason: 'app-budget'; retryAfter: number }
  | { reason: 'user-quota'; retryAfter: number }
  | { reason: 'busy'; retryAfter: number }
  | { reason: 'user-busy'; retryAfter: number }
  | { reason: 'blocked'; retryAfter: number };

export interface Admission {
  /** Records what the request used, per model (null when the provider reported nothing), and frees its reservation. */
  settle(usage: readonly BilledUsage[] | null): Promise<void>;
}

export interface GuardOptions {
  store: UsageStore;
  limits: SpendLimits;
  /** The configured model; reservations are priced at its rate. */
  model: string;
  /** Prices per model; a model without one is charged `unknownPrice` (default: the dearest listed rate). */
  priceOf: (model: string) => ModelPrice | null;
  unknownPrice?: ModelPrice;
  maxOutputTokens: number;
  /** Forces the companion off; the admin switch cannot turn it back on. */
  disabledByEnv?: boolean;
  now?: () => number;
}

const SWITCH_KEY = 'companion.enabled';
const STRIKE_WINDOW_MS = 10 * 60_000;
const BLOCK_MS = 60 * 60_000;
const SWITCH_REFRESH_MS = 5_000;

export const dayPeriod = (ms: number) => `d:${new Date(ms).toISOString().slice(0, 10)}`;
export const monthPeriod = (ms: number) => `m:${new Date(ms).toISOString().slice(0, 7)}`;

function secondsToNextUtcDay(ms: number): number {
  const d = new Date(ms);
  return Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - ms) / 1000);
}
function secondsToNextUtcMonth(ms: number): number {
  const d = new Date(ms);
  return Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - ms) / 1000);
}

const tokensOf = (t: { inputTokens: number; outputTokens: number; cacheWriteTokens: number }) =>
  t.inputTokens + t.outputTokens + t.cacheWriteTokens;

export interface GuardStatus {
  enabled: boolean;
  disabledByEnv: boolean;
  model: string;
  limits: SpendLimits;
  inFlight: number;
  today: UsageTotals;
  month: UsageTotals;
  blockedSubjects: number;
}

export class CompanionGuard {
  private readonly now: () => number;
  private inFlight = 0;
  private reservedMicroUsd = 0;
  private readonly perSubject = new Map<string, { inFlight: number; reservedTokens: number }>();
  private readonly strikes = new Map<string, { count: number; windowEnds: number; blockedUntil: number }>();
  private switchCache: { enabled: boolean; readAt: number } | null = null;

  constructor(private readonly opts: GuardOptions) {
    this.now = opts.now ?? Date.now;
    if (!opts.priceOf(opts.model)) throw new Error(`companion: no price known for model ${opts.model}`);
  }

  private get price(): ModelPrice {
    return this.opts.priceOf(this.opts.model)!;
  }

  async enabled(): Promise<boolean> {
    if (this.opts.disabledByEnv) return false;
    const t = this.now();
    if (this.switchCache && t - this.switchCache.readAt < SWITCH_REFRESH_MS) return this.switchCache.enabled;
    const stored = await this.opts.store.getSetting(SWITCH_KEY);
    const enabled = stored !== 'false';
    this.switchCache = { enabled, readAt: t };
    return enabled;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await this.opts.store.setSetting(SWITCH_KEY, enabled ? 'true' : 'false');
    this.switchCache = { enabled, readAt: this.now() };
  }

  /** Counts a rejected request; enough of them in 10 minutes blocks the subject for an hour. */
  strike(subject: string): void {
    const t = this.now();
    let s = this.strikes.get(subject);
    if (!s || s.windowEnds <= t) {
      s = { count: 0, windowEnds: t + STRIKE_WINDOW_MS, blockedUntil: s?.blockedUntil ?? 0 };
      this.strikes.set(subject, s);
    }
    s.count += 1;
    if (s.count >= this.opts.limits.strikesBeforeBlock) s.blockedUntil = t + BLOCK_MS;
    if (this.strikes.size > 50_000) {
      for (const [k, v] of this.strikes) {
        if (v.windowEnds <= t && v.blockedUntil <= t) this.strikes.delete(k);
        if (this.strikes.size <= 25_000) break;
      }
    }
  }

  blockedFor(subject: string): number {
    const s = this.strikes.get(subject);
    const t = this.now();
    return s && s.blockedUntil > t ? Math.ceil((s.blockedUntil - t) / 1000) : 0;
  }

  /** Admits a request whose prompt has `inputChars` characters, or says why not. */
  async admit(subject: string, inputChars: number): Promise<Admission | Refusal> {
    const { limits } = this.opts;
    if (!(await this.enabled()) || limits.appDailyUsd <= 0 || limits.appMonthlyUsd <= 0) return { reason: 'paused' };
    const blocked = this.blockedFor(subject);
    if (blocked > 0) return { reason: 'blocked', retryAfter: blocked };
    if (this.inFlight >= limits.maxConcurrent) return { reason: 'busy', retryAfter: 10 };
    const mine = this.perSubject.get(subject) ?? { inFlight: 0, reservedTokens: 0 };
    if (mine.inFlight >= limits.maxConcurrentPerUser) return { reason: 'user-busy', retryAfter: 5 };

    const t = this.now();
    const day = dayPeriod(t);
    const month = monthPeriod(t);
    const reserveTokens = estimateInputTokens(inputChars) + this.opts.maxOutputTokens;
    const reserveMicroUsd = costMicroUsd(
      { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: estimateInputTokens(inputChars), outputTokens: this.opts.maxOutputTokens },
      this.price,
    );
    // Reserve before awaiting the store, so requests arriving meanwhile see this one.
    this.inFlight += 1;
    this.reservedMicroUsd += reserveMicroUsd;
    mine.inFlight += 1;
    mine.reservedTokens += reserveTokens;
    this.perSubject.set(subject, mine);
    const release = () => {
      this.inFlight -= 1;
      this.reservedMicroUsd -= reserveMicroUsd;
      mine.inFlight -= 1;
      mine.reservedTokens -= reserveTokens;
      if (mine.inFlight === 0) this.perSubject.delete(subject);
    };

    let totals: UsageTotals[];
    try {
      totals = await this.opts.store.totals([
        { subject: 'app', period: day },
        { subject: 'app', period: month },
        { subject, period: day },
        { subject, period: month },
      ]);
    } catch (err) {
      release();
      throw err;
    }
    const [appDay, appMonth, userDay, userMonth] = totals as [UsageTotals, UsageTotals, UsageTotals, UsageTotals];
    // Other requests in flight (this one's reservation is already included in the counters).
    const appReserved = this.reservedMicroUsd;
    const userReserved = mine.reservedTokens;
    let refusal: Refusal | null = null;
    if (appDay.costMicroUsd + appReserved > limits.appDailyUsd * 1e6) {
      refusal = { reason: 'app-budget', retryAfter: secondsToNextUtcDay(t) };
    } else if (appMonth.costMicroUsd + appReserved > limits.appMonthlyUsd * 1e6) {
      refusal = { reason: 'app-budget', retryAfter: secondsToNextUtcMonth(t) };
    } else if (tokensOf(userDay) + userReserved > limits.userDailyTokens) {
      refusal = { reason: 'user-quota', retryAfter: secondsToNextUtcDay(t) };
    } else if (tokensOf(userMonth) + userReserved > limits.userMonthlyTokens) {
      refusal = { reason: 'user-quota', retryAfter: secondsToNextUtcMonth(t) };
    }
    if (refusal) {
      release();
      return refusal;
    }

    let settled = false;
    return {
      settle: async (usage) => {
        if (settled) return;
        settled = true;
        release();
        const unknown = this.opts.unknownPrice ?? UNKNOWN_MODEL_PRICE;
        const worstCase: TokenUsage = {
          inputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: estimateInputTokens(inputChars),
          outputTokens: this.opts.maxOutputTokens,
        };
        const entries = usage && usage.length > 0 ? usage : null;
        const delta: UsageTotals = entries
          ? entries.reduce<UsageTotals>(
              (t, u) => ({
                requests: 1,
                inputTokens: t.inputTokens + u.inputTokens,
                outputTokens: t.outputTokens + u.outputTokens,
                cacheWriteTokens: t.cacheWriteTokens + u.cacheWriteTokens,
                cacheReadTokens: t.cacheReadTokens + u.cacheReadTokens,
                costMicroUsd: t.costMicroUsd + costMicroUsd(u, this.opts.priceOf(u.model) ?? unknown),
              }),
              { ...ZERO_TOTALS, requests: 1 },
            )
          : { requests: 1, ...worstCase, costMicroUsd: costMicroUsd(worstCase, this.price) };
        // Recorded against the period the request started in.
        const keys: UsageKey[] = [
          { subject: 'app', period: day },
          { subject: 'app', period: month },
          { subject, period: day },
          { subject, period: month },
        ];
        await this.opts.store.record(keys, delta);
      },
    };
  }

  async status(): Promise<GuardStatus> {
    const t = this.now();
    const [today, month] = await this.opts.store.totals([
      { subject: 'app', period: dayPeriod(t) },
      { subject: 'app', period: monthPeriod(t) },
    ]);
    let blockedSubjects = 0;
    for (const s of this.strikes.values()) if (s.blockedUntil > t) blockedSubjects += 1;
    return {
      enabled: await this.enabled(),
      disabledByEnv: !!this.opts.disabledByEnv,
      model: this.opts.model,
      limits: this.opts.limits,
      inFlight: this.inFlight,
      today: today ?? ZERO_TOTALS,
      month: month ?? ZERO_TOTALS,
      blockedSubjects,
    };
  }
}

export const isRefusal = (r: Admission | Refusal): r is Refusal => 'reason' in r;
