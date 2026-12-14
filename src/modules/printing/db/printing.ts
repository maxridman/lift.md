import { and, desc, eq, isNotNull, lt, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { DemoState, JobError, JobStatus, PrinterStatus } from "../engine/status";
import { printer, printJob } from "./schema";

/** Data access for the printing module (service/*.ts). Printing tables only. */
export type PrinterRow = typeof printer.$inferSelect;
export type PrintJobRow = typeof printJob.$inferSelect;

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
 * Takes the oldest queued job of one of these printers, skipping printers
 * that already have a job `sending` (one at a time each). SKIP LOCKED keeps
 * two gateways from taking the same job.
 */
export async function claimJob(
  db: DbExecutor,
  printerIds: readonly string[],
  now: Date,
): Promise<{ id: string; printerId: string; payload: string } | null> {
  if (printerIds.length === 0) return null;
  const { rows } = await db.execute<{ id: string; printer_id: string; payload: string }>(sql`
    UPDATE printing.print_job j
       SET status = 'sending', sending_since = ${now}
     WHERE j.id = (
       SELECT q.id FROM printing.print_job q
        WHERE q.status = 'queued'
          AND q.printer_id IN (${sql.join(
            printerIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
          AND NOT EXISTS (SELECT 1 FROM printing.print_job s
                           WHERE s.printer_id = q.printer_id AND s.status = 'sending')
        ORDER BY q.created_at, q.id
        LIMIT 1
        FOR UPDATE SKIP LOCKED)
    RETURNING j.id, j.printer_id, j.payload`);
  const row = rows[0];
  return row ? { id: row.id, printerId: row.printer_id, payload: row.payload ?? "" } : null;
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
