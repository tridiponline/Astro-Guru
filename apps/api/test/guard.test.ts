import { describe, expect, it } from 'vitest';
import type { ModelPrice } from '@astro-guru/ai';
import { CompanionGuard, DEFAULT_SPEND_LIMITS, isRefusal, type Admission, type SpendLimits } from '../src/companion/guard';
import { memoryUsageStore } from '../src/companion/usage-store';

// $1 per million input and cache-write tokens, $10 per million output tokens.
const PRICE: ModelPrice = { inputPerMTok: 1, outputPerMTok: 10, cacheWritePerMTok: 1, cacheReadPerMTok: 0.1 };
const T0 = Date.UTC(2026, 0, 15, 12, 0, 0);

function setup(limits: Partial<SpendLimits> = {}, maxOutputTokens = 1000) {
  let now = T0;
  const store = memoryUsageStore();
  const guard = new CompanionGuard({
    store,
    limits: { ...DEFAULT_SPEND_LIMITS, ...limits },
    model: 'test-model',
    priceOf: (m) => (m === 'test-model' ? PRICE : null),
    maxOutputTokens,
    now: () => now,
  });
  return { guard, store, advance: (ms: number) => (now += ms) };
}

async function admitted(p: Promise<Admission | ReturnType<typeof Object>>): Promise<Admission> {
  const r = (await p) as Admission;
  if (isRefusal(r as never)) throw new Error(`refused: ${JSON.stringify(r)}`);
  return r;
}

const usage = (output: number, input = 100, model = 'test-model') => [{ model, inputTokens: input, outputTokens: output, cacheWriteTokens: 0, cacheReadTokens: 0 }];

describe('companion guard', () => {
  it('records actual usage and cost for the app and the person, per day and month', async () => {
    const { guard, store } = setup();
    const a = await admitted(guard.admit('user:1', 400));
    await a.settle(usage(500));
    const [appDay, userMonth] = await store.totals([
      { subject: 'app', period: 'd:2026-01-15' },
      { subject: 'user:1', period: 'm:2026-01' },
    ]);
    // 100 input × $1 + 500 output × $10 per million = 5100 micro-dollars.
    expect(appDay).toMatchObject({ requests: 1, inputTokens: 100, outputTokens: 500, costMicroUsd: 5100 });
    expect(userMonth).toMatchObject({ requests: 1, costMicroUsd: 5100 });
  });

  it('charges the worst case when a reply ends without a usage report', async () => {
    const { guard, store } = setup({}, 1000);
    const a = await admitted(guard.admit('user:1', 400));
    await a.settle(null);
    const [appDay] = await store.totals([{ subject: 'app', period: 'd:2026-01-15' }]);
    // 400 chars → at most 264 prompt tokens (written to cache) + 1000 output tokens.
    expect(appDay).toMatchObject({ requests: 1, cacheWriteTokens: 264, outputTokens: 1000, costMicroUsd: 264 + 10_000 });
  });

  it('refuses once the app-wide daily cap would be exceeded, until the next UTC day', async () => {
    // Worst case per request: 264 + 10,000 micro-dollars; the cap allows two.
    const { guard, advance } = setup({ appDailyUsd: 0.021, maxConcurrent: 10, maxConcurrentPerUser: 10 });
    const a = await admitted(guard.admit('user:1', 400));
    const b = await admitted(guard.admit('user:2', 400));
    // Reservations count while requests are in flight: a third would overshoot.
    expect(await guard.admit('user:3', 400)).toEqual({ reason: 'app-budget', retryAfter: 12 * 3600 });
    await a.settle(usage(10));
    await b.settle(usage(10));
    // Actual use was small, so there is room again.
    await admitted(guard.admit('user:3', 400)).then((c) => c.settle(usage(10)));
    advance(24 * 3600_000);
    await admitted(guard.admit('user:3', 400));
  });

  it('refuses once the monthly cap is reached, with Retry-After at the next month', async () => {
    const { guard, store } = setup({ appMonthlyUsd: 1 });
    await store.record([{ subject: 'app', period: 'm:2026-01' }], {
      requests: 1,
      inputTokens: 0,
      outputTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      costMicroUsd: 995_000,
    });
    const r = await guard.admit('user:1', 400);
    expect(r).toMatchObject({ reason: 'app-budget' });
    expect((r as { retryAfter: number }).retryAfter).toBe((Date.UTC(2026, 1, 1) - T0) / 1000);
  });

  it('enforces the per-person daily token budget without affecting others', async () => {
    const { guard } = setup({ userDailyTokens: 3000 });
    await admitted(guard.admit('user:1', 400)).then((a) => a.settle(usage(1500, 500)));
    // 2000 used; the next request reserves 264 + 1000 tokens, more than the 1000 left.
    expect(await guard.admit('user:1', 400)).toMatchObject({ reason: 'user-quota' });
    await admitted(guard.admit('user:2', 400));
  });

  it('limits concurrency app-wide and per person, and frees slots when requests settle', async () => {
    const { guard } = setup({ maxConcurrent: 2, maxConcurrentPerUser: 1 });
    const a = await admitted(guard.admit('user:1', 10));
    expect(await guard.admit('user:1', 10)).toEqual({ reason: 'user-busy', retryAfter: 5 });
    const b = await admitted(guard.admit('user:2', 10));
    expect(await guard.admit('user:3', 10)).toEqual({ reason: 'busy', retryAfter: 10 });
    await a.settle(usage(1));
    await b.settle(usage(1));
    await a.settle(usage(1)); // settling twice changes nothing
    expect((await guard.status()).inFlight).toBe(0);
    await admitted(guard.admit('user:3', 10));
  });

  it('pauses with the emergency switch, and the environment switch cannot be overridden', async () => {
    const { guard } = setup();
    await guard.setEnabled(false);
    expect(await guard.admit('user:1', 10)).toEqual({ reason: 'paused' });
    await guard.setEnabled(true);
    await admitted(guard.admit('user:1', 10));

    const forced = new CompanionGuard({
      store: memoryUsageStore(),
      limits: DEFAULT_SPEND_LIMITS,
      model: 'm',
      priceOf: () => PRICE,
      maxOutputTokens: 100,
      disabledByEnv: true,
    });
    await forced.setEnabled(true);
    expect(await forced.admit('user:1', 10)).toEqual({ reason: 'paused' });
  });

  it('a zero cap means paused', async () => {
    const { guard } = setup({ appDailyUsd: 0 });
    expect(await guard.admit('user:1', 10)).toEqual({ reason: 'paused' });
  });

  it('blocks a subject for an hour after repeated rejected requests', async () => {
    const { guard, advance } = setup({ strikesBeforeBlock: 3 });
    guard.strike('addr:x');
    guard.strike('addr:x');
    await admitted(guard.admit('addr:x', 10)).then((a) => a.settle(usage(1)));
    guard.strike('addr:x');
    expect(await guard.admit('addr:x', 10)).toEqual({ reason: 'blocked', retryAfter: 3600 });
    await admitted(guard.admit('addr:y', 10));
    advance(3600_000);
    await admitted(guard.admit('addr:x', 10));
  });

  it('prices each model of a fallback reply at its own rate, and an unknown model at the dearest rate', async () => {
    const store = memoryUsageStore();
    const cheap: ModelPrice = { inputPerMTok: 0.1, outputPerMTok: 1, cacheWritePerMTok: 0.1, cacheReadPerMTok: 0.01 };
    const dear: ModelPrice = { inputPerMTok: 50, outputPerMTok: 100, cacheWritePerMTok: 60, cacheReadPerMTok: 5 };
    const guard = new CompanionGuard({
      store,
      limits: DEFAULT_SPEND_LIMITS,
      model: 'main',
      priceOf: (m) => (m === 'main' ? PRICE : m === 'cheap' ? cheap : null),
      unknownPrice: dear,
      maxOutputTokens: 100,
      now: () => T0,
    });
    // A refused first attempt on the main model, then the fallback model's reply.
    await admitted(guard.admit('user:1', 10)).then((a) => a.settle([...usage(100, 0, 'main'), ...usage(1000, 0, 'cheap')]));
    await admitted(guard.admit('user:1', 10)).then((a) => a.settle(usage(10, 0, 'mystery')));
    const [day] = await store.totals([{ subject: 'app', period: 'd:2026-01-15' }]);
    expect(day).toMatchObject({ requests: 2, outputTokens: 1110 });
    expect(day!.costMicroUsd).toBe(100 * 10 + 1000 * 1 + 10 * 100);
  });

  it('refuses to start without a price for the configured model', () => {
    expect(
      () => new CompanionGuard({ store: memoryUsageStore(), limits: DEFAULT_SPEND_LIMITS, model: 'x', priceOf: () => null, maxOutputTokens: 1 }),
    ).toThrow(/no price/);
  });
});
