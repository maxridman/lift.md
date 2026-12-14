import { and, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";

import { type DbExecutor, postgresError } from "@/platform/db/transaction";

import type { DemoState, JobError, JobStatus, PrinterStatus } from "../engine/status";
import { printer, printJob } from "./schema";

/** Data access for the printing module (service/*.ts). Printing tables only. */
export type PrinterRow = typeof printer.$inferSelect;
export type PrintJobRow = typeof printJob.$inferSelect;
export interface ClaimedJob {
  id: string;
  printerId: string;
  payload: string;
  labelCount: number;
}

export async function selectPrinters(db: DbExecutor): Promise<PrinterRow[]> {
  return db.select().from(printer).orderBy(printer.name, printer.id);
}

export async function selectPrinter(
  db: DbExecutor,
  id: string,
  lock = false,
): Promise<PrinterRow | null> {
  const query = db.select().from(printer).where(eq(printer.id, id));
  const [row] = lock ? await query.for("update") : await query;
  return row ?? null;
}

export async function selectPrinterBySerial(
  db: DbExecutor,
  serial: string,
): Promise<PrinterRow | null> {
  const [row] = await db.select().from(printer).where(eq(printer.serial, serial));
  return row ?? null;
}

export async function insertPrinter(db: DbExecutor, row: typeof printer.$inferInsert) {
  await db.insert(printer).values(row);
}

export async function updatePrinterRow(
  db: DbExecutor,
  id: string,
  set: Partial<
    Pick<PrinterRow, "name" | "enabled" | "secretHash" | "demoState" | "status" | "statusDetail">
  > & { lastSeenAt?: Date },
  now: Date,
) {
  await db
    .update(printer)
    .set({ ...set, updatedAt: now })
    .where(eq(printer.id, id));
}

/** The gateway's view of a printer: seen now, with a status. */
export async function setPrinterStatus(
  db: DbExecutor,
  id: string,
  status: PrinterStatus,
  detail: string | null,
  now: Date,
) {
  await db
    .update(printer)
    .set({ status, statusDetail: detail, lastSeenAt: now })
    .where(eq(printer.id, id));
}

export async function selectDemoPrinters(
  db: DbExecutor,
): Promise<{ id: string; serial: string; demoState: DemoState }[]> {
  const rows = await db
    .select({ id: printer.id, serial: printer.serial, demoState: printer.demoState })
    .from(printer)
    .where(and(eq(printer.kind, "demo"), eq(printer.enabled, true), isNotNull(printer.demoState)));
  return rows.map((r) => ({ ...r, demoState: r.demoState as DemoState }));
}

export async function insertJob(db: DbExecutor, row: typeof printJob.$inferInsert) {
  await db.insert(printJob).values(row);
}

export async function selectJob(
  db: DbExecutor,
  id: string,
  lock = false,
): Promise<PrintJobRow | null> {
  const query = db.select().from(printJob).where(eq(printJob.id, id));
  const [row] = lock ? await query.for("update") : await query;
  return row ?? null;
}

/** Newest first; one requester's jobs, or everyone's. */
export async function selectRecentJobs(
  db: DbExecutor,
  filter: { requestedBy?: string; printerId?: string; limit: number },
): Promise<PrintJobRow[]> {
  const where = and(
    filter.requestedBy ? eq(printJob.requestedBy, filter.requestedBy) : undefined,
    filter.printerId ? eq(printJob.printerId, filter.printerId) : undefined,
  );
  return db
    .select()
    .from(printJob)
    .where(where)
    .orderBy(desc(printJob.createdAt), desc(printJob.id))
    .limit(filter.limit);
}

/**
 * Takes the oldest queued job of one of these enabled printers, skipping
 * printers that already have a job `sending` (one at a time each). SKIP
 * LOCKED keeps two gateways from taking the same job; the partial unique
 * index `print_job_one_sending_uq` keeps two concurrent claims from putting
 * two jobs of one printer on their way, and the loser simply gets null.
 */
export async function claimJob(
  db: DbExecutor,
  printerIds: readonly string[],
  now: Date,
): Promise<ClaimedJob | null> {
  if (printerIds.length === 0) return null;
  const claim = db.execute<{
    id: string;
    printer_id: string;
    payload: string;
    label_count: number;
  }>(sql`
    UPDATE printing.print_job j
       SET status = 'sending', sending_since = ${now}
     WHERE j.id = (
       SELECT q.id FROM printing.print_job q
        WHERE q.status = 'queued'
          AND q.printer_id IN (${sql.join(
            printerIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
          AND EXISTS (SELECT 1 FROM printing.printer p
                       WHERE p.id = q.printer_id AND p.enabled)
          AND NOT EXISTS (SELECT 1 FROM printing.print_job s
                           WHERE s.printer_id = q.printer_id AND s.status = 'sending')
        ORDER BY q.created_at, q.id
        LIMIT 1
        FOR UPDATE OF q SKIP LOCKED)
    RETURNING j.id, j.printer_id, j.payload, j.label_count`);
  try {
    const row = (await claim).rows[0];
    return row
      ? {
          id: row.id,
          printerId: row.printer_id,
          payload: row.payload ?? "",
          labelCount: row.label_count,
        }
      : null;
  } catch (error) {
    if (postgresError(error)?.code === "23505") return null;
    throw error;
  }
}

/** A job that was claimed but never written to a socket goes back to the queue. */
export async function releaseJob(db: DbExecutor, id: string): Promise<boolean> {
  const rows = await db
    .update(printJob)
    .set({ status: "queued", sendingSince: null })
    .where(and(eq(printJob.id, id), eq(printJob.status, "sending")))
    .returning({ id: printJob.id });
  return rows.length > 0;
}

/** Enabled flag and secret hash of these printers, for checking live connections. */
export async function selectPrinterLogins(
  db: DbExecutor,
  ids: readonly string[],
): Promise<{ id: string; enabled: boolean; secretHash: string }[]> {
  if (ids.length === 0) return [];
  return db
    .select({ id: printer.id, enabled: printer.enabled, secretHash: printer.secretHash })
    .from(printer)
    .where(inArray(printer.id, [...ids]));
}

/** Ends a job that is `from`; false when it already moved on. */
export async function endJob(
  db: DbExecutor,
  id: string,
  from: JobStatus,
  to: { status: JobStatus; errorCode: JobError | null },
  now: Date,
): Promise<PrintJobRow | null> {
  const [row] = await db
    .update(printJob)
    .set({ status: to.status, errorCode: to.errorCode, sendingSince: null, finishedAt: now })
    .where(and(eq(printJob.id, id), eq(printJob.status, from)))
    .returning();
  return row ?? null;
}

/** `sending` jobs older than the lease: never resent, they become `unknown`. */
export async function expireSending(db: DbExecutor, before: Date, now: Date) {
  return db
    .update(printJob)
    .set({ status: "unknown", sendingSince: null, finishedAt: now })
    .where(and(eq(printJob.status, "sending"), lt(printJob.sendingSince, before)))
    .returning();
}

/** Jobs still queued since before `before`: their printer stayed away, so they fail as offline. */
export async function failStaleQueued(db: DbExecutor, before: Date, now: Date) {
  return db
    .update(printJob)
    .set({ status: "failed", errorCode: "offline", finishedAt: now })
    .where(and(eq(printJob.status, "queued"), lt(printJob.createdAt, before)))
    .returning();
}

/** Clears ZPL from jobs that ended before `before` (the audit row stays). */
export async function clearPayloads(db: DbExecutor, before: Date): Promise<number> {
  const rows = await db
    .update(printJob)
    .set({ payload: null })
    .where(and(isNotNull(printJob.payload), lt(printJob.finishedAt, before)))
    .returning({ id: printJob.id });
  return rows.length;
}
