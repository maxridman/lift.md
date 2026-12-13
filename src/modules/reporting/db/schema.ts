import { sql } from "drizzle-orm";
import { check, index, integer, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Postgres schema owned by the reporting module (docs/DATABASE.md, ADR-060).
 * Only the refresh log is declared here: the materialized views over other
 * modules' v_public_* views and the SECURITY DEFINER refresh function are in
 * the hand-written part of migration 0046 and are read with the `sql` tag.
 */
export const reportingSchema = pgSchema("reporting");

export const REFRESH_TRIGGERS = ["nightly", "period_closed", "period_reopened", "manual"] as const;
export type RefreshTrigger = (typeof REFRESH_TRIGGERS)[number];

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");

/** One row per refresh attempt; append-only. */
export const refreshRun = reportingSchema.table(
  "refresh_run",
  {
    id: uuid().primaryKey(),
    trigger: text().notNull(),
    status: text().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    durationMs: integer("duration_ms").notNull(),
    errorCode: text("error_code"),
  },
  (t) => [
    check("refresh_run_trigger_ck", sql.raw(`"trigger" IN (${list(REFRESH_TRIGGERS)})`)),
    check("refresh_run_status_ck", sql.raw(`status IN ('ok','failed')`)),
    check("refresh_run_error_ck", sql`(${t.status} = 'failed') = (${t.errorCode} IS NOT NULL)`),
    index("refresh_run_started_idx").on(t.startedAt),
  ],
);
