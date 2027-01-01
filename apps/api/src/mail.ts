import { randomUUID } from 'node:crypto';
import { createTransport, type Transporter } from 'nodemailer';
import { interpolate, isLocale, lookup, type Locale } from '@astro-guru/i18n';

/**
 * Account email: verification, password reset, and notices. Messages are
 * plain text in the person's language. Addresses, links (they carry one-time
 * tokens) and bodies are never logged.
 *
 * Transports:
 * - `smtp`: any SMTP provider (SMTP_URL, MAIL_FROM). Required in production.
 * - `dev-mailbox`: development only. Messages are kept in this process's
 *   memory and shown at GET /v1/dev/mailbox; nothing is sent. The apps label
 *   it as a development mailbox.
 * - `off`: no email. Email verification is then not required (development).
 */
export type MailKind = 'verify-email' | 'reset-password' | 'existing-account' | 'password-changed';

export interface MailMessage {
  to: string;
  kind: MailKind;
  locale: Locale;
  subject: string;
  text: string;
  /** The action link in the message, if any (kept separately for the dev mailbox). */
  link: string | null;
}

export interface Mailer {
  readonly transport: 'smtp' | 'dev-mailbox' | 'off';
  send(message: MailMessage): Promise<void>;
}

export interface StoredMail extends MailMessage {
  id: string;
  createdAt: string;
}

export interface DevMailbox extends Mailer {
  readonly transport: 'dev-mailbox';
  /** Newest first; only messages to `to` when given. */
  list(to?: string): StoredMail[];
  clear(): void;
}

const KEYS: Record<MailKind, string> = {
  'verify-email': 'verify',
  'reset-password': 'reset',
  'existing-account': 'existing',
  'password-changed': 'changed',
};

/** Builds a message in the person's language from the `mail.*` strings. */
export function composeMail(kind: MailKind, to: string, locale: Locale, link: string | null): MailMessage {
  const k = KEYS[kind];
  const body = interpolate(lookup(locale, `mail.${k}.body`), { link: link ?? '' });
  const ignore = kind === 'existing-account' || kind === 'password-changed' ? '' : `\n\n${lookup(locale, 'mail.ignore')}`;
  return {
    to,
    kind,
    locale,
    subject: lookup(locale, `mail.${k}.subject`),
    text: `${body}${ignore}\n\n— ${lookup(locale, 'mail.signature')}\n`,
    link,
  };
}

/**
 * The language for account email: the app's `x-astro-locale` header, else the
 * first Accept-Language tag we support, else English.
 */
export function mailLocale(request?: Request): Locale {
  const explicit = request?.headers.get('x-astro-locale')?.trim().toLowerCase();
  if (explicit && isLocale(explicit)) return explicit;
  for (const part of (request?.headers.get('accept-language') ?? '').split(',')) {
    const tag = part.split(';')[0]?.trim().toLowerCase().split('-')[0];
    if (tag && isLocale(tag)) return tag;
  }
  return 'en';
}

export function devMailbox(max = 200): DevMailbox {
  let messages: StoredMail[] = [];
  return {
    transport: 'dev-mailbox',
    async send(message) {
      messages.unshift({ ...message, id: randomUUID(), createdAt: new Date().toISOString() });
      if (messages.length > max) messages = messages.slice(0, max);
    },
    list(to) {
      const want = to?.trim().toLowerCase();
      return want ? messages.filter((m) => m.to.toLowerCase() === want) : [...messages];
    },
    clear() {
      messages = [];
    },
  };
}

export interface SmtpOptions {
  /** smtp(s)://user:pass@host:port */
  url: string;
  /** "Astro Guru <no-reply@example.com>" */
  from: string;
  /** For tests: a prepared nodemailer transport (e.g. jsonTransport). */
  transporter?: Transporter;
  /**
   * Refuse to send unless the connection is encrypted: smtps:// is TLS from
   * the start; for smtp:// this makes STARTTLS mandatory. On in production.
   */
  requireTLS?: boolean;
}

export function smtpMailer(opts: SmtpOptions): Mailer {
  const transporter = opts.transporter ?? createTransport(opts.requireTLS ? { url: opts.url, requireTLS: true } : opts.url);
  return {
    transport: 'smtp',
    async send(message) {
      await transporter.sendMail({
        from: opts.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        headers: { 'Content-Language': message.locale },
      });
    },
  };
}

export const noMailer: Mailer = {
  transport: 'off',
  async send() {
    throw new Error('No mail transport is configured');
  },
};

export interface RecipientLimits {
  /** Account emails one address may receive per rolling hour. Default 5. */
  perHour?: number;
  /** ... and per rolling day. Default 20. */
  perDay?: number;
  /** Addresses remembered at most (oldest forgotten first). Default 10,000. */
  maxAddresses?: number;
}

/**
 * Caps how much account email one address receives, whoever asks for it.
 * Better Auth's own limits are per client address, so without this anyone
 * using many addresses could flood a mailbox with resets and notices. State
 * is per process: a deployment with several instances multiplies the caps.
 */
export class RecipientLimiter {
  private readonly perHour: number;
  private readonly perDay: number;
  private readonly maxAddresses: number;
  private readonly sent = new Map<string, number[]>();

  constructor(limits: RecipientLimits = {}) {
    this.perHour = limits.perHour ?? 5;
    this.perDay = limits.perDay ?? 20;
    this.maxAddresses = limits.maxAddresses ?? 10_000;
  }

  /** Records a send and returns true, or returns false when the address is over a cap. */
  allow(to: string, now = Date.now()): boolean {
    const key = to.trim().toLowerCase();
    const recent = (this.sent.get(key) ?? []).filter((t) => t > now - 86_400_000);
    if (recent.length >= this.perDay || recent.filter((t) => t > now - 3_600_000).length >= this.perHour) {
      this.sent.set(key, recent);
      return false;
    }
    recent.push(now);
    this.sent.delete(key);
    this.sent.set(key, recent);
    while (this.sent.size > this.maxAddresses) this.sent.delete(this.sent.keys().next().value!);
    return true;
  }
}
