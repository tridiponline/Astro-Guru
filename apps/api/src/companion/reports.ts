import { randomUUID } from 'node:crypto';
import { asc, desc, eq, lt } from 'drizzle-orm';
import type { CompanionReport } from '@astro-guru/ai';
import type { Database } from '../db/client';
import { companionReport } from '../db/schema';

/**
 * Replies people reported from the app, kept for the operator to review
 * (Google Play requires in-app reporting of AI-generated content). A report
 * holds only what the person chose to send: the reason, an optional note, the
 * question and the reply. Rows are deleted after 90 days, or with the account.
 */
export interface StoredReport extends Omit<CompanionReport, 'signature'> {
  id: string;
  subject: string;
  createdAt: string;
}

export interface ReportStore {
  add(subject: string, report: CompanionReport, at: Date): Promise<string>;
  list(limit: number): Promise<StoredReport[]>;
  /** One person's reports, oldest first (for their data export). */
  listBySubject(subject: string): Promise<StoredReport[]>;
  remove(id: string): Promise<boolean>;
  forget(subject: string): Promise<void>;
  prune(before: Date): Promise<void>;
}

export function memoryReportStore(): ReportStore {
  const rows: StoredReport[] = [];
  return {
    async add(subject, { signature: _s, ...r }, at) {
      const id = randomUUID();
      rows.push({ id, subject, createdAt: at.toISOString(), ...r });
      return id;
    },
    async list(limit) {
      return [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
    },
    async listBySubject(subject) {
      return rows.filter((r) => r.subject === subject).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async remove(id) {
      const i = rows.findIndex((r) => r.id === id);
      if (i >= 0) rows.splice(i, 1);
      return i >= 0;
    },
    async forget(subject) {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.subject === subject) rows.splice(i, 1);
    },
    async prune(before) {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.createdAt < before.toISOString()) rows.splice(i, 1);
    },
  };
}

function toStored(r: typeof companionReport.$inferSelect): StoredReport {
  return {
    id: r.id,
    subject: r.subject,
    reason: r.reason as StoredReport['reason'],
    note: r.note,
    question: r.question,
    reply: r.reply,
    model: r.model,
    locale: r.locale as StoredReport['locale'],
    createdAt: r.createdAt.toISOString(),
  };
}

export function databaseReportStore(db: Database): ReportStore {
  const t = companionReport;
  return {
    async add(subject, r, at) {
      const id = randomUUID();
      await db.insert(t).values({ id, subject, reason: r.reason, note: r.note, question: r.question, reply: r.reply, model: r.model, locale: r.locale, createdAt: at });
      return id;
    },
    async list(limit) {
      return (await db.select().from(t).orderBy(desc(t.createdAt)).limit(limit)).map(toStored);
    },
    async listBySubject(subject) {
      return (await db.select().from(t).where(eq(t.subject, subject)).orderBy(asc(t.createdAt))).map(toStored);
    },
    async remove(id) {
      return (await db.delete(t).where(eq(t.id, id)).returning()).length > 0;
    },
    async forget(subject) {
      await db.delete(t).where(eq(t.subject, subject));
    },
    async prune(before) {
      await db.delete(t).where(lt(t.createdAt, before));
    },
  };
}
