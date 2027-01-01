import { Hono } from 'hono';
import { MAX_NAME_LENGTH } from '../auth';
import type { DevMailbox, Mailer } from '../mail';

export interface AccountConfig {
  /** Sign-in waits until the email address is confirmed. */
  emailVerification: boolean;
  mail: Mailer['transport'];
  /** Development only: account email is held at /v1/dev/mailbox instead of being sent. */
  devMailbox: boolean;
  password: { min: number; max: number };
  nameMaxLength: number;
}

/** GET /v1/account/config: what the sign-up and sign-in screens need to know. */
export function accountRoutes(cfg: { mailer: Mailer; requireEmailVerification: boolean }) {
  const r = new Hono();
  const body: AccountConfig = {
    emailVerification: cfg.requireEmailVerification,
    mail: cfg.mailer.transport,
    devMailbox: cfg.mailer.transport === 'dev-mailbox',
    password: { min: 10, max: 128 },
    nameMaxLength: MAX_NAME_LENGTH,
  };
  r.get('/config', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(body);
  });
  return r;
}

export const DEV_MAILBOX_NOTICE =
  'Development mailbox: these messages were never sent. They are kept in the API server’s memory (newest first) so account email can be tested without a mail provider. Production uses SMTP.';

/** Loopback callers only (the developer's own machine). `unknown` is an in-process test request with no socket. */
export function isLoopbackClient(address: string | undefined): boolean {
  if (!address) return false;
  return address === 'unknown' || address === '::1' || address.startsWith('127.') || address.startsWith('::ffff:127.');
}

/**
 * GET /v1/dev/mailbox?to=<email>. Mounted only when MAIL_TRANSPORT=dev-mailbox,
 * which production refuses, and it answers only requests from this machine:
 * the messages hold live verification and reset links.
 */
export function devMailboxRoutes(box: DevMailbox) {
  const r = new Hono<{ Variables: { clientAddress?: string } }>();
  r.get('/', (c) => {
    if (!isLoopbackClient(c.get('clientAddress'))) return c.json({ error: 'not_found' }, 404);
    c.header('Cache-Control', 'no-store');
    return c.json({ notice: DEV_MAILBOX_NOTICE, messages: box.list(c.req.query('to')) });
  });
  return r;
}
