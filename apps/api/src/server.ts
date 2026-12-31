import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createAuth } from './auth';
import { openPglite, openPostgres } from './db/client';
import { loadEnv } from './env';
import { meRoutes } from './routes/me';

const env = loadEnv();
const handle = env.DATABASE_URL ? await openPostgres(env.DATABASE_URL) : await openPglite(env.PGLITE_DIR);
const auth = createAuth(handle.db, { secret: env.BETTER_AUTH_SECRET, baseURL: env.BETTER_AUTH_URL, trustedOrigins: env.corsOrigins });

const app = createApp({
  corsOrigins: env.corsOrigins,
  extraRoutes: (a) => {
    a.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
    a.route('/v1/me', meRoutes(handle.db, auth));
  },
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.info(`[api] listening on http://localhost:${info.port} (${env.DATABASE_URL ? 'postgres' : 'pglite'})`);
});

const shutdown = () => {
  server.close();
  void handle.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
