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
}

export function smtpMailer(opts: SmtpOptions): Mailer {
  const transporter = opts.transporter ?? createTransport(opts.url);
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
