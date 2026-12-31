import { serve } from '@hono/node-server';
import { offlineProvider, type CompanionProvider } from '@astro-guru/ai';
import { anthropicProvider } from '@astro-guru/ai/anthropic';
import { createApp } from './app';
import { createAuth } from './auth';
import { openPglite, openPostgres } from './db/client';
import { loadEnv } from './env';
import { meRoutes } from './routes/me';

const env = loadEnv();
const handle = env.DATABASE_URL ? await openPostgres(env.DATABASE_URL) : await openPglite(env.PGLITE_DIR);
const auth = createAuth(handle.db, { secret: env.BETTER_AUTH_SECRET, baseURL: env.BETTER_AUTH_URL, trustedOrigins: env.corsOrigins });

const companionProvider: CompanionProvider | null =
  env.COMPANION_PROVIDER === 'anthropic'
    ? anthropicProvider({ model: env.COMPANION_MODEL, effort: env.COMPANION_EFFORT })
    : env.COMPANION_PROVIDER === 'offline'
      ? offlineProvider()
      : null;

const app = createApp({
  corsOrigins: env.corsOrigins,
  companion: {
    provider: companionProvider,
    access: env.COMPANION_ACCESS,
    resolveUser: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    perMinute: env.COMPANION_PER_MINUTE,
    perDay: env.COMPANION_PER_DAY,
  },
  extraRoutes: (a) => {
    a.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
    a.route('/v1/me', meRoutes(handle.db, auth));
  },
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.info(`[api] listening on http://localhost:${info.port} (${env.DATABASE_URL ? 'postgres' : 'pglite'}; companion: ${companionProvider?.id ?? 'off'}, ${env.COMPANION_ACCESS})`);
});

const shutdown = () => {
  server.close();
  void handle.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
