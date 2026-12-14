import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  DEMO_STATES,
  JOB_ERRORS,
  JOB_STATUSES,
  PRINTER_KINDS,
  PRINTER_STATUSES,
} from "../engine/status";

/**
 * Postgres schema owned by the printing module (ADR-072, docs/DATABASE.md).
 * Printers that connect to us over Zebra Weblink (or the built-in demo
 * printer) and the jobs sent to them. The module knows nothing about lifts:
 * a job is opaque ZPL plus a source reference. Grants are in the hand-written
 * part of the migration; the app never deletes rows.
 */
export const printingSchema = pgSchema("printing");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const printer = printingSchema.table(
  "printer",
  {
    id: uuid().primaryKey(),
    name: text().notNull(),
    kind: text().notNull(),
    /** The printer's serial number (Weblink `unique_id`), its login name. */
    serial: text().notNull(),
    /** SHA-256 of a random 256-bit secret, hex; the secret is shown once. */
    secretHash: text("secret_hash").notNull(),
    enabled: boolean().notNull().default(true),
    status: text().notNull().default("offline"),
    statusDetail: text("status_detail"),
    /** Demo printer only: what it pretends (ready, paper out, ...). */
    demoState: text("demo_state"),
    lastSeenAt: at("last_seen_at"),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("printer_serial_uq").on(t.serial),
    check("printer_kind_ck", sql.raw(`kind IN (${list(PRINTER_KINDS)})`)),
    check("printer_status_ck", sql.raw(`status IN (${list(PRINTER_STATUSES)})`)),
    check("printer_name_ck", sql`length(${t.name}) BETWEEN 1 AND 100`),
    check("printer_serial_ck", sql`${t.serial} ~ '^[A-Za-z0-9-]{4,40}$'`),
    check(
      "printer_demo_ck",
      sql.raw(
        `(kind = 'demo') = (demo_state IS NOT NULL) AND (demo_state IS NULL OR demo_state IN (${list(DEMO_STATES)}))`,
      ),
    ),
  ],
);

export const printJob = printingSchema.table(
  "print_job",
  {
    id: uuid().primaryKey(),
    printerId: uuid("printer_id").notNull(),
    /** Who asked, for example `register.qr`; the consumer of `printing.job.done.v1` filters on it. */
    sourceModule: text("source_module").notNull(),
    /** Ids the source needs back when the job is done (for stickers: the tag ids). */
    sourceRef: jsonb("source_ref").notNull().default({}),
    /** The ZPL; cleared 30 days after the job ends. */
    payload: text(),
    labelCount: integer("label_count").notNull(),
    status: text().notNull().default("queued"),
    /** When the gateway took it; a `sending` job older than the lease becomes `unknown`. */
    sendingSince: at("sending_since"),
    errorCode: text("error_code"),
    requestedBy: uuid("requested_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    finishedAt: at("finished_at"),
  },
  (t) => [
    foreignKey({
      name: "print_job_printer_fk",
      columns: [t.printerId],
      foreignColumns: [printer.id],
    }),
    index("print_job_printer_status_idx").on(t.printerId, t.status, t.createdAt),
    index("print_job_requested_by_idx").on(t.requestedBy, t.createdAt),
    // One job on its way per printer, even with two gateways (a rolling deploy).
    uniqueIndex("print_job_one_sending_uq")
      .on(t.printerId)
      .where(sql`${t.status} = 'sending'`),
    // The sweeps: open jobs by age, and ended jobs that still hold ZPL.
    index("print_job_open_idx")
      .on(t.status, t.createdAt)
      .where(sql`${t.status} IN ('queued', 'sending')`),
    index("print_job_payload_idx")
      .on(t.finishedAt)
      .where(sql`${t.payload} IS NOT NULL`),
    check("print_job_status_ck", sql.raw(`status IN (${list(JOB_STATUSES)})`)),
    check(
      "print_job_error_ck",
      sql.raw(`error_code IS NULL OR error_code IN (${list(JOB_ERRORS)})`),
    ),
    check("print_job_source_ck", sql`${t.sourceModule} ~ '^[a-z]+(\\.[a-z_]+)*$'`),
    check("print_job_count_ck", sql`${t.labelCount} BETWEEN 0 AND 1000`),
    check("print_job_sending_ck", sql`(${t.status} = 'sending') = (${t.sendingSince} IS NOT NULL)`),
    check(
      "print_job_finished_ck",
      sql`(${t.status} IN ('queued', 'sending')) = (${t.finishedAt} IS NULL)`,
    ),
  ],
);
