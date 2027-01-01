import { eq } from 'drizzle-orm';
import { offlineProvider, priceFor, type CompanionProvider } from '@astro-guru/ai';
import { anthropicProvider, DEFAULT_COMPANION_MODEL } from '@astro-guru/ai/anthropic';
import { createApp, type AppOptions } from './app';
import { createAuth } from './auth';
import { parseTrustedProxies, withVerifiedClientAddress } from './client-address';
import { CompanionGuard } from './companion/guard';
import { databaseReportStore } from './companion/reports';
import { databaseUsageStore } from './companion/usage-store';
import type { DatabaseHandle } from './db/client';
import { companionUsage, verification } from './db/schema';
import type { Env } from './env';
import { devMailbox, noMailer, smtpMailer, type Mailer, type RecipientLimits } from './mail';
import { accountRoutes, devMailboxRoutes } from './routes/account';
import { adminRoutes } from './routes/admin';
import { companionKeys } from './routes/companion';
import { meRoutes } from './routes/me';

export interface ServerDeps {
  handle: DatabaseHandle;
  /** Overrides the transport chosen by MAIL_TRANSPORT (tests pass a dev mailbox). */
  mailer?: Mailer;
  /** Overrides the provider chosen by COMPANION_PROVIDER (tests pass a fake). */
  companionProvider?: CompanionProvider | null;
  peerAddress?: AppOptions['peerAddress'];
  /**
   * Minimum response time for sign-up, reset and verification requests, so
   * their timing says nothing about whether an address has an account.
   * Default: 400 ms with production rules, else 0.
   */
  authResponseFloorMs?: number;
  /** Caps on account email per recipient (tests lower them). */
  mailLimits?: RecipientLimits;
}

/** Auth endpoints whose work differs for known and unknown addresses. */
const FLOORED_AUTH_PATHS = new Set(['/api/auth/sign-up/email', '/api/auth/request-password-reset', '/api/auth/send-verification-email']);

export function mailerFromEnv(env: Env): Mailer {
  if (env.MAIL_TRANSPORT === 'smtp') return smtpMailer({ url: env.SMTP_URL!, from: env.MAIL_FROM!, requireTLS: env.SMTP_REQUIRE_TLS });
  if (env.MAIL_TRANSPORT === 'dev-mailbox') return devMailbox();
  return noMailer;
}

function providerFromEnv(env: Env): CompanionProvider | null {
  if (env.COMPANION_PROVIDER === 'anthropic') {
    return anthropicProvider({
      model: env.COMPANION_MODEL ?? DEFAULT_COMPANION_MODEL,
      effort: env.COMPANION_EFFORT,
      maxTokens: env.COMPANION_MAX_OUTPUT_TOKENS,
      // The route's own timeout bounds the whole reply; the SDK's covers one attempt.
      timeoutMs: env.COMPANION_TIMEOUT_MS,
      maxRetries: 1,
    });
  }
  return env.COMPANION_PROVIDER === 'offline' ? offlineProvider() : null;
}

/**
 * The whole API wired from configuration: database, accounts, email, the
 * companion with its spending controls, and the operator endpoints.
 * server.ts adds the HTTP listener; tests call this directly.
 */
export function buildServer(env: Env, deps: ServerDeps) {
  const { db } = deps.handle;
  const trustedProxies = parseTrustedProxies(env.TRUSTED_PROXIES);
  const mailer = deps.mailer ?? mailerFromEnv(env);
  const usageStore = databaseUsageStore(db);
  const reportStore = databaseReportStore(db);
  const companionRefs = companionKeys(env.BETTER_AUTH_SECRET);

  // Mail deliveries run in the background; tests (and shutdown) can wait for them.
  const pending = new Set<Promise<unknown>>();
  const background = (task: Promise<unknown>) => {
    pending.add(task);
    void task.finally(() => pending.delete(task));
  };
  const settled = async () => {
    while (pending.size) await Promise.allSettled([...pending]);
  };
  const floorMs = deps.authResponseFloorMs ?? (env.production ? 400 : 0);

  // Data about an account kept outside the user table's cascade.
  const onUserDeleted = async (userId: string) => {
    await usageStore.forget(`user:${userId}`);
    await reportStore.forget(companionRefs.ref(`user:${userId}`));
    // Outstanding reset and delete tokens name the user id.
    await db.delete(verification).where(eq(verification.value, userId));
  };

  const auth = createAuth(db, {
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins: env.trustedOrigins,
    mailer,
    requireEmailVerification: env.AUTH_REQUIRE_EMAIL_VERIFICATION,
    appUrl: env.APP_URL,
    onUserDeleted,
    rateLimit: env.production,
    mailLimits: deps.mailLimits,
    background,
    resetRedirectOrigins: [...env.corsOrigins, env.APP_URL],
  });

  const model = env.COMPANION_MODEL ?? DEFAULT_COMPANION_MODEL;
  const provider = deps.companionProvider !== undefined ? deps.companionProvider : providerFromEnv(env);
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
    ...(deps.peerAddress ? { peerAddress: deps.peerAddress } : {}),
    companion: {
      provider: env.COMPANION_DISABLED && !guard ? null : provider,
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
      a.on(['GET', 'POST'], '/api/auth/*', async (c) => {
        const started = Date.now();
        const res = await auth.handler(withVerifiedClientAddress(c.req.raw, c.get('clientAddress')));
        if (floorMs > 0 && c.req.method === 'POST' && FLOORED_AUTH_PATHS.has(new URL(c.req.url).pathname)) {
          const wait = floorMs - (Date.now() - started);
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        }
        return res;
      });
      a.route('/v1/account', accountRoutes({ mailer, requireEmailVerification: env.AUTH_REQUIRE_EMAIL_VERIFICATION }));
      if (mailer.transport === 'dev-mailbox' && 'list' in mailer) a.route('/v1/dev/mailbox', devMailboxRoutes(mailer as ReturnType<typeof devMailbox>));
      a.route(
        '/v1/me',
        meRoutes(db, auth, {
          exportExtra: async (userId) => ({
            companionUsage: (await db.select().from(companionUsage).where(eq(companionUsage.subject, `user:${userId}`))).map((u) => ({
              period: u.period,
              requests: u.requests,
              inputTokens: Number(u.inputTokens),
              outputTokens: Number(u.outputTokens),
            })),
            // Replies the person reported, with their question and note (deleted with the account).
            companionReports: (await reportStore.listBySubject(companionRefs.ref(`user:${userId}`))).map(({ subject: _s, ...r }) => r),
          }),
        }),
      );
      if (env.ADMIN_TOKEN) a.route('/v1/admin', adminRoutes({ token: env.ADMIN_TOKEN, guard, store: usageStore, reports: reportStore }));
    },
  });

  /** Day-level usage rows and reports are kept for 90 days (month totals remain). */
  const prune = async (now = Date.now()) => {
    const cutoff = new Date(now - 90 * 86_400_000);
    await usageStore.prune(cutoff.toISOString().slice(0, 10));
    await reportStore.prune(cutoff);
  };

  return { app, auth, mailer, guard, provider, prune, trustedProxies, settled };
}
