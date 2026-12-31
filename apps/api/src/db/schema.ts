import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Database schema. The first four tables are Better Auth's (JS property names
 * must stay camelCase: Better Auth validates them at startup). `user_data`
 * holds the opt-in synced copy of the local-first app document.
 */
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: ts('created_at').defaultNow().notNull(),
  updatedAt: ts('updated_at').defaultNow().$onUpdate(() => new Date()).notNull(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: ts('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: ts('created_at').defaultNow().notNull(),
    updatedAt: ts('updated_at').$onUpdate(() => new Date()).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [index('session_userId_idx').on(t.userId)],
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: ts('access_token_expires_at'),
    refreshTokenExpiresAt: ts('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: ts('created_at').defaultNow().notNull(),
    updatedAt: ts('updated_at').$onUpdate(() => new Date()).notNull(),
  },
  (t) => [index('account_userId_idx').on(t.userId)],
);

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: ts('expires_at').notNull(),
    createdAt: ts('created_at').defaultNow().notNull(),
    updatedAt: ts('updated_at').defaultNow().$onUpdate(() => new Date()).notNull(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
);

export const userData = pgTable('user_data', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  /** The validated AppData document from @astro-guru/domain. */
  data: jsonb('data').notNull(),
  /** Incremented on every write; clients send it back for optimistic concurrency. */
  revision: integer('revision').notNull().default(1),
  updatedAt: ts('updated_at').defaultNow().$onUpdate(() => new Date()).notNull(),
});

/**
 * AI companion usage counters: token counts and cost per subject and period,
 * never content. Subjects are `app`, `user:<id>` or `addr:<keyed hash>`;
 * periods are `d:YYYY-MM-DD` or `m:YYYY-MM` (UTC). See companion/usage-store.ts.
 * No foreign key to `user`: account deletion removes the rows explicitly.
 */
export const companionUsage = pgTable(
  'companion_usage',
  {
    subject: text('subject').notNull(),
    period: text('period').notNull(),
    requests: integer('requests').notNull().default(0),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
    cacheWriteTokens: bigint('cache_write_tokens', { mode: 'number' }).notNull().default(0),
    cacheReadTokens: bigint('cache_read_tokens', { mode: 'number' }).notNull().default(0),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull().default(0),
    updatedAt: ts('updated_at').defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.subject, t.period] }), index('companion_usage_period_idx').on(t.period)],
);

/** Runtime switches an operator can flip without a deploy (the companion's emergency stop). */
export const appSetting = pgTable('app_setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: ts('updated_at').defaultNow().notNull(),
});

/**
 * Replies someone reported from the app (reason, optional note, the question
 * and reply they chose to send). Kept for review for 90 days; `subject` is the
 * keyed hash used for usage counters, not an account id or address.
 */
export const companionReport = pgTable(
  'companion_report',
  {
    id: text('id').primaryKey(),
    subject: text('subject').notNull(),
    reason: text('reason').notNull(),
    note: text('note').notNull().default(''),
    question: text('question').notNull(),
    reply: text('reply').notNull(),
    model: text('model').notNull().default(''),
    locale: text('locale').notNull(),
    createdAt: ts('created_at').defaultNow().notNull(),
  },
  (t) => [index('companion_report_created_idx').on(t.createdAt), index('companion_report_subject_idx').on(t.subject)],
);

export const authSchema = { user, session, account, verification };
export const schema = { ...authSchema, userData, companionUsage, appSetting, companionReport };
