import { serve } from '@hono/node-server';
import { offlineProvider, priceFor, type CompanionProvider } from '@astro-guru/ai';
import { anthropicProvider, DEFAULT_COMPANION_MODEL } from '@astro-guru/ai/anthropic';
import { createApp } from './app';
import { createAuth } from './auth';
import { parseTrustedProxies, withVerifiedClientAddress } from './client-address';
import { CompanionGuard } from './companion/guard';
import { databaseReportStore } from './companion/reports';
import { databaseUsageStore } from './companion/usage-store';
import { openPglite, openPostgres } from './db/client';
import { loadEnv } from './env';
import { adminRoutes } from './routes/admin';
import { companionKeys } from './routes/companion';
import { meRoutes } from './routes/me';

const env = loadEnv();
const trustedProxies = parseTrustedProxies(env.TRUSTED_PROXIES);
const handle = env.DATABASE_URL ? await openPostgres(env.DATABASE_URL) : await openPglite(env.PGLITE_DIR);
const auth = createAuth(handle.db, { secret: env.BETTER_AUTH_SECRET, baseURL: env.BETTER_AUTH_URL, trustedOrigins: env.corsOrigins });
const usageStore = databaseUsageStore(handle.db);
const reportStore = databaseReportStore(handle.db);
const companionRefs = companionKeys(env.BETTER_AUTH_SECRET);

const model = env.COMPANION_MODEL ?? DEFAULT_COMPANION_MODEL;
const companionProvider: CompanionProvider | null =
  env.COMPANION_PROVIDER === 'anthropic'
    ? anthropicProvider({
        model,
        effort: env.COMPANION_EFFORT,
        maxTokens: env.COMPANION_MAX_OUTPUT_TOKENS,
        // The route's own timeout bounds the whole reply; the SDK's covers one attempt.
        timeoutMs: env.COMPANION_TIMEOUT_MS,
        maxRetries: 1,
      })
    : env.COMPANION_PROVIDER === 'offline'
      ? offlineProvider()
      : null;

// Spending caps apply to the paid model; the offline provider costs nothing.
const guard =
  env.COMPANION_PROVIDER === 'anthropic'
    ? new CompanionGuard({
        store: usageStore,
        model,
        priceOf: (m) => priceFor(m),
        maxOutputTokens: env.COMPANION_MAX_OUTPUT_TOKENS,
        disabledByEnv: env.COMPANION_DISABLED,
        limits: {
          appDailyUsd: env.COMPANION_DAILY_USD,
          appMonthlyUsd: env.COMPANION_MONTHLY_USD,
          userDailyTokens: env.COMPANION_USER_DAILY_TOKENS,
          userMonthlyTokens: env.COMPANION_USER_MONTHLY_TOKENS,
          maxConcurrent: env.COMPANION_MAX_CONCURRENT,
          maxConcurrentPerUser: env.COMPANION_MAX_CONCURRENT_PER_USER,
          strikesBeforeBlock: 30,
        },
      })
    : null;

const app = createApp({
  corsOrigins: env.corsOrigins,
  trustedProxies,
  companion: {
    provider: env.COMPANION_DISABLED && !guard ? null : companionProvider,
    access: env.COMPANION_ACCESS,
    resolveUser: async (headers) => {
      const s = await auth.api.getSession({ headers });
      return s ? { id: s.user.id, emailVerified: s.user.emailVerified } : null;
    },
    requireVerifiedEmail: env.COMPANION_REQUIRE_VERIFIED_EMAIL,
    guard,
    reports: reportStore,
    secret: env.BETTER_AUTH_SECRET,
    perMinute: env.COMPANION_PER_MINUTE,
    perDay: env.COMPANION_PER_DAY,
    timeoutMs: env.COMPANION_TIMEOUT_MS,
  },
  extraRoutes: (a) => {
    a.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(withVerifiedClientAddress(c.req.raw, c.get('clientAddress'))));
    a.route(
      '/v1/me',
      meRoutes(handle.db, auth, {
        onDelete: async (userId) => {
          await usageStore.forget(`user:${userId}`);
          await reportStore.forget(companionRefs.ref(`user:${userId}`));
        },
      }),
    );
    if (env.ADMIN_TOKEN) a.route('/v1/admin', adminRoutes({ token: env.ADMIN_TOKEN, guard, store: usageStore, reports: reportStore }));
  },
});

// Day-level usage rows and reports are kept for 90 days (month totals remain); pruned daily.
const pruneUsage = () => {
  const cutoff = new Date(Date.now() - 90 * 86_400_000);
  const failed = (err: unknown) => console.error('[api] prune failed', err instanceof Error ? err.name : typeof err);
  usageStore.prune(cutoff.toISOString().slice(0, 10)).catch(failed);
  reportStore.prune(cutoff).catch(failed);
};
pruneUsage();
const pruneTimer = setInterval(pruneUsage, 86_400_000);
pruneTimer.unref();

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  const companion = companionProvider ? `${companionProvider.id}, ${env.COMPANION_ACCESS}${guard ? `, caps $${env.COMPANION_DAILY_USD}/day $${env.COMPANION_MONTHLY_USD}/month` : ''}` : 'off';
  console.info(`[api] listening on http://localhost:${info.port} (${env.DATABASE_URL ? 'postgres' : 'pglite'}; companion: ${companion}; trusted proxies: ${trustedProxies.size})`);
});

const shutdown = () => {
  server.close();
  void handle.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
