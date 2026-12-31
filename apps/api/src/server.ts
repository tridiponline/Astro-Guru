import { serve } from '@hono/node-server';
import { openPglite, openPostgres } from './db/client';
import { loadEnv } from './env';
import { buildServer } from './server-app';

const env = loadEnv();
const handle = env.DATABASE_URL ? await openPostgres(env.DATABASE_URL) : await openPglite(env.PGLITE_DIR);
const { app, provider, guard, mailer, prune, trustedProxies } = buildServer(env, { handle });

const pruneQuietly = () => void prune().catch((err: unknown) => console.error('[api] prune failed', err instanceof Error ? err.name : typeof err));
pruneQuietly();
const pruneTimer = setInterval(pruneQuietly, 86_400_000);
pruneTimer.unref();

if (mailer.transport === 'dev-mailbox') {
  console.warn('[api] MAIL_TRANSPORT=dev-mailbox: account email is not sent; read it at /v1/dev/mailbox (development only).');
}

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  const companion = provider ? `${provider.id}, ${env.COMPANION_ACCESS}${guard ? `, caps $${env.COMPANION_DAILY_USD}/day $${env.COMPANION_MONTHLY_USD}/month` : ''}` : 'off';
  console.info(
    `[api] listening on http://localhost:${info.port} (${env.DATABASE_URL ? 'postgres' : 'pglite'}; mail: ${mailer.transport}; companion: ${companion}; trusted proxies: ${trustedProxies.size})`,
  );
});

const shutdown = () => {
  server.close();
  void handle.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
