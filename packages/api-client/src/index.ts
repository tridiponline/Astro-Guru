import { z } from 'zod';
import { appDocument, parseAppDocument, type AppData, type AppDocumentResult } from '@astro-guru/domain';

/**
 * Typed client for the account and sync endpoints, shared by the web and
 * mobile apps. Browsers use the API's HttpOnly session cookie
 * (`{ kind: 'cookie' }`, requests are sent with credentials); the native app
 * keeps the bearer token from `set-auth-token` in secure storage
 * (`{ kind: 'bearer' }`).
 *
 * Every response is validated, and failures become an AccountError with a
 * stable `code` the screens translate; server messages are never shown raw.
 */

export const AccountConfigSchema = z.object({
  emailVerification: z.boolean(),
  mail: z.enum(['smtp', 'dev-mailbox', 'off']),
  devMailbox: z.boolean(),
  password: z.object({ min: z.number().int(), max: z.number().int() }),
  nameMaxLength: z.number().int(),
});
export type AccountConfig = z.infer<typeof AccountConfigSchema>;

export const AccountUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
});
export type AccountUser = z.infer<typeof AccountUserSchema>;

const SessionSchema = z.object({ user: AccountUserSchema }).nullable();
const SignUpSchema = z.object({ token: z.string().nullable().optional(), user: AccountUserSchema });
const SignInSchema = z.object({ token: z.string().nullable().optional(), user: AccountUserSchema });
// The document itself is read with parseAppDocument, which also handles
// versions this build does not know (see AppDataSchema, "Compatibility").
const SyncSchema = z.object({ data: z.unknown(), revision: z.number().int(), updatedAt: z.string() });
const ConflictSchema = z.object({ error: z.literal('conflict'), data: z.unknown(), revision: z.number().int() });

export const DevMailSchema = z.object({
  id: z.string(),
  to: z.string(),
  kind: z.enum(['verify-email', 'reset-password', 'existing-account', 'password-changed']),
  subject: z.string(),
  text: z.string(),
  link: z.string().nullable(),
  createdAt: z.string(),
});
export type DevMail = z.infer<typeof DevMailSchema>;
const DevMailboxSchema = z.object({ notice: z.string(), messages: z.array(DevMailSchema) });

export type AccountErrorCode =
  | 'invalid-credentials'
  | 'email-not-verified'
  | 'weak-password'
  | 'invalid-email'
  | 'invalid-name'
  | 'invalid-token'
  | 'reauth-required'
  | 'document-too-new'
  | 'signed-out'
  | 'rate-limited'
  | 'unavailable'
  | 'network'
  | 'unexpected';

export class AccountError extends Error {
  constructor(
    readonly code: AccountErrorCode,
    readonly status: number | null,
  ) {
    super(code);
    this.name = 'AccountError';
  }
}

const BY_SERVER_CODE: Record<string, AccountErrorCode> = {
  INVALID_EMAIL_OR_PASSWORD: 'invalid-credentials',
  EMAIL_NOT_VERIFIED: 'email-not-verified',
  PASSWORD_TOO_SHORT: 'weak-password',
  PASSWORD_TOO_LONG: 'weak-password',
  INVALID_PASSWORD: 'invalid-credentials',
  INVALID_EMAIL: 'invalid-email',
  INVALID_NAME: 'invalid-name',
  INVALID_IMAGE: 'invalid-name',
  INVALID_TOKEN: 'invalid-token',
  reauth_required: 'reauth-required',
  document_too_new: 'document-too-new',
};

async function failure(res: Response): Promise<AccountError> {
  const body = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
  const mapped = BY_SERVER_CODE[body.code ?? ''] ?? BY_SERVER_CODE[body.error ?? ''];
  if (mapped) return new AccountError(mapped, res.status);
  if (res.status === 401) return new AccountError('signed-out', 401);
  if (res.status === 429) return new AccountError('rate-limited', 429);
  if (res.status >= 500) return new AccountError('unavailable', res.status);
  return new AccountError('unexpected', res.status);
}

export type AccountAuth =
  | { kind: 'cookie' }
  | {
      kind: 'bearer';
      getToken: () => string | null | Promise<string | null>;
      setToken: (token: string | null) => void | Promise<void>;
    };

export interface AccountClientOptions {
  /** API origin, e.g. https://api.example.org (no trailing slash). */
  baseUrl: string;
  auth: AccountAuth;
  /** The app's language, so account email arrives in it. */
  locale?: () => string;
  fetch?: typeof fetch;
}

/**
 * A conflict carries the server's copy, already read with parseAppDocument:
 * it can be too new for this build (then do not merge; ask for an update).
 */
export type PutResult = { ok: true; revision: number } | { ok: false; conflict: { document: AppDocumentResult | null; revision: number } };

export function createAccountClient(opts: AccountClientOptions) {
  const doFetch = opts.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

  async function call(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (init.json !== undefined) headers.set('content-type', 'application/json');
    const locale = opts.locale?.();
    if (locale) headers.set('x-astro-locale', locale);
    if (opts.auth.kind === 'bearer') {
      const token = await opts.auth.getToken();
      if (token) headers.set('authorization', `Bearer ${token}`);
    }
    const { json, ...rest } = init;
    try {
      return await doFetch(`${opts.baseUrl}${path}`, {
        ...rest,
        headers,
        ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
        ...(opts.auth.kind === 'cookie' ? { credentials: 'include' as const } : {}),
      });
    } catch {
      throw new AccountError('network', null);
    }
  }

  async function parse<T>(res: Response, schema: z.ZodType<T>): Promise<T> {
    if (!res.ok) throw await failure(res);
    const parsed = schema.safeParse(await res.json().catch(() => undefined));
    if (!parsed.success) throw new AccountError('unexpected', res.status);
    return parsed.data;
  }

  async function keepToken(res: Response) {
    if (opts.auth.kind === 'bearer') {
      const token = res.headers.get('set-auth-token');
      if (token) await opts.auth.setToken(token);
    }
  }

  return {
    async config(): Promise<AccountConfig> {
      return parse(await call('/v1/account/config'), AccountConfigSchema);
    },

    /**
     * Creates the account. With email verification on, the answer is the same
     * whether or not the address was already registered: show "check your
     * email" either way.
     */
    async signUp(input: { name: string; email: string; password: string; callbackURL: string }): Promise<{ signedIn: boolean; user: AccountUser }> {
      const res = await call('/api/auth/sign-up/email', { method: 'POST', json: input });
      const body = await parse(res, SignUpSchema);
      await keepToken(res);
      return { signedIn: !!body.token, user: body.user };
    },

    async signIn(input: { email: string; password: string; callbackURL?: string }): Promise<AccountUser> {
      const res = await call('/api/auth/sign-in/email', { method: 'POST', json: input });
      const body = await parse(res, SignInSchema);
      await keepToken(res);
      return body.user;
    },

    async signOut(): Promise<void> {
      const res = await call('/api/auth/sign-out', { method: 'POST', json: {} });
      if (opts.auth.kind === 'bearer') await opts.auth.setToken(null);
      if (!res.ok && res.status !== 401) throw await failure(res);
    },

    /** The signed-in account, or null. */
    async session(): Promise<AccountUser | null> {
      const res = await call('/api/auth/get-session');
      if (res.status === 401) return null;
      const body = await parse(res, SessionSchema);
      return body?.user ?? null;
    },

    async resendVerification(input: { email: string; callbackURL: string }): Promise<void> {
      const res = await call('/api/auth/send-verification-email', { method: 'POST', json: input });
      if (!res.ok) throw await failure(res);
    },

    /** Always succeeds for a well-formed address, whether or not it has an account. */
    async requestPasswordReset(input: { email: string; redirectTo: string }): Promise<void> {
      const res = await call('/api/auth/request-password-reset', { method: 'POST', json: input });
      if (!res.ok) throw await failure(res);
    },

    async resetPassword(input: { token: string; newPassword: string }): Promise<void> {
      const res = await call('/api/auth/reset-password', { method: 'POST', json: input });
      if (!res.ok) throw await failure(res);
    },

    /**
     * Changes the password and signs every other device out; this device stays
     * signed in (bearer mode keeps the new token). A wrong current password is
     * AccountError 'invalid-credentials'.
     */
    async changePassword(input: { currentPassword: string; newPassword: string }): Promise<void> {
      const res = await call('/api/auth/change-password', { method: 'POST', json: { ...input, revokeOtherSessions: true } });
      if (!res.ok) throw await failure(res);
      await keepToken(res);
    },

    /**
     * Signs out every other device and browser; this one stays signed in.
     * (Listing sessions is left out on purpose: the server's list includes
     * each session's token, which the apps do not need to hold.)
     */
    async signOutOtherDevices(): Promise<void> {
      const res = await call('/api/auth/revoke-other-sessions', { method: 'POST', json: {} });
      if (!res.ok) throw await failure(res);
    },

    /** Needs the password unless the session is a few minutes old; AccountError 'reauth-required' otherwise. */
    async deleteAccount(input: { password?: string } = {}): Promise<void> {
      const res = await call('/v1/me', { method: 'DELETE', json: input });
      if (!res.ok) throw await failure(res);
      if (opts.auth.kind === 'bearer') await opts.auth.setToken(null);
    },

    /** Everything the server holds about the account, as the JSON text to save. */
    async exportData(): Promise<string> {
      const res = await call('/v1/me/export');
      if (!res.ok) throw await failure(res);
      return res.text();
    },

    /** The synced document, or null before the first upload. */
    async getSyncData(): Promise<{ document: AppDocumentResult; revision: number } | null> {
      const res = await call('/v1/me/data');
      if (res.status === 404) return null;
      const body = await parse(res, SyncSchema);
      return { document: parseAppDocument(body.data), revision: body.revision };
    },

    /**
     * Uploads with optimistic concurrency; a conflict returns the server's
     * copy to merge. Pass `extras` (from parseAppDocument) to keep fields a
     * newer app version added. A server too old for the document answers
     * AccountError 'document-too-new'.
     */
    async putSyncData(data: AppData, revision: number | null, extras: Record<string, unknown> = {}): Promise<PutResult> {
      const res = await call('/v1/me/data', {
        method: 'PUT',
        json: appDocument(data, extras),
        headers: revision === null ? {} : { 'if-match': `"${revision}"` },
      });
      if (res.status === 409) {
        const body = await parse(new Response(await res.text(), { status: 200 }), ConflictSchema);
        return { ok: false, conflict: { document: body.data === null ? null : parseAppDocument(body.data), revision: body.revision } };
      }
      const body = await parse(res, z.object({ revision: z.number().int() }));
      return { ok: true, revision: body.revision };
    },

    /** Development only: the labelled in-memory mailbox (404 elsewhere). */
    async devMailbox(to: string): Promise<{ notice: string; messages: DevMail[] }> {
      return parse(await call(`/v1/dev/mailbox?to=${encodeURIComponent(to)}`), DevMailboxSchema);
    },
  };
}

export type AccountClient = ReturnType<typeof createAccountClient>;
