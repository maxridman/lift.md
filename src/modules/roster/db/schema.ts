import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { ENTRY_STATUSES, MAX_CREW_DAYS, TEAMS } from "../engine/roster";

/**
 * Postgres schema owned by the roster module (CRM revision 2 PR C, ADR-081,
 * docs/DATABASE.md). One row per person and day for a maintenance visit, per
 * person and date range for an installer on a project. Lifts, projects and
 * people are named by id only (no cross-schema foreign keys). The app never
 * deletes rows: an entry is cancelled.
 */
export const rosterSchema = pgSchema("roster");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const entry = rosterSchema.table(
  "entry",
  {
    id: uuid().primaryKey(),
    team: text().notNull(),
    personId: uuid("person_id").notNull(),
    startOn: date("start_on", { mode: "string" }).notNull(),
    endOn: date("end_on", { mode: "string" }).notNull(),
    elevatorId: uuid("elevator_id"),
    projectId: uuid("project_id"),
    status: text().notNull().default("planned"),
    note: text(),
    /** The service log entry that recorded the visit (servicing). */
    visitRef: uuid("visit_ref"),
    visitedAt: at("visited_at"),
    cancelReason: text("cancel_reason"),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("entry_team_ck", sql.raw(`team IN (${list(TEAMS)})`)),
    check("entry_status_ck", sql.raw(`status IN (${list(ENTRY_STATUSES)})`)),
    check(
      "entry_target_ck",
      sql`(${t.team} = 'maintenance' AND ${t.elevatorId} IS NOT NULL AND ${t.projectId} IS NULL AND ${t.startOn} = ${t.endOn})
        OR (${t.team} = 'installation' AND ${t.projectId} IS NOT NULL AND ${t.elevatorId} IS NULL)`,
    ),
    check("entry_dates_ck", sql.raw(`end_on >= start_on AND end_on - start_on < ${MAX_CREW_DAYS}`)),
    check(
      "entry_visited_ck",
      sql`(${t.status} = 'visited') = (${t.visitedAt} IS NOT NULL) AND (${t.status} <> 'visited' OR ${t.team} = 'maintenance')`,
    ),
    check(
      "entry_cancel_ck",
      sql`(${t.status} = 'cancelled') = (${t.cancelReason} IS NOT NULL) AND (${t.cancelReason} IS NULL OR length(${t.cancelReason}) BETWEEN 3 AND 500)`,
    ),
    check("entry_note_ck", sql`${t.note} IS NULL OR length(${t.note}) <= 1000`),
    check("entry_version_ck", sql`${t.version} >= 1`),
    index("entry_week_idx").on(t.team, t.startOn, t.endOn),
    index("entry_person_idx").on(t.personId, t.startOn),
    index("entry_project_idx")
      .on(t.projectId)
      .where(sql`${t.projectId} IS NOT NULL AND ${t.status} <> 'cancelled'`),
    // One live visit per person, lift and day; one live stretch per person, project and start day.
    uniqueIndex("entry_visit_live_uq")
      .on(t.personId, t.elevatorId, t.startOn)
      .where(sql`${t.team} = 'maintenance' AND ${t.status} <> 'cancelled'`),
    uniqueIndex("entry_crew_live_uq")
      .on(t.personId, t.projectId, t.startOn)
      .where(sql`${t.team} = 'installation' AND ${t.status} <> 'cancelled'`),
  ],
);
