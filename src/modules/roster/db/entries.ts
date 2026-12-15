import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { Team } from "../engine/roster";
import { entry } from "./schema";

/** Data access for roster entries (ADR-081). Only this module touches roster.entry. */
export type EntryRow = typeof entry.$inferSelect;

/** Most entries one week view returns (a team of ~30 people, a few a day). */
export const WEEK_LIMIT = 2000;

export async function insertEntries(
  db: DbExecutor,
  rows: (typeof entry.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await db.insert(entry).values(rows);
}

/**
 * Inserts a Visited entry for a visit nobody planned; false when the person
 * already has a live entry for that lift and day (entry_visit_live_uq).
 */
export async function insertVisitedEntry(
  db: DbExecutor,
  row: typeof entry.$inferInsert,
): Promise<boolean> {
  const inserted = await db
    .insert(entry)
    .values(row)
    .onConflictDoNothing({
      target: [entry.personId, entry.elevatorId, entry.startOn],
      where: sql`${entry.team} = 'maintenance' AND ${entry.status} <> 'cancelled'`,
    })
    .returning({ id: entry.id });
  return inserted.length > 0;
}

export async function selectEntry(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<EntryRow | undefined> {
  const query = db.select().from(entry).where(eq(entry.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

/** The person's live maintenance entry for a lift and day, locked. */
export async function selectLiveVisit(
  db: DbExecutor,
  personId: string,
  elevatorId: string,
  day: string,
): Promise<EntryRow | undefined> {
  const [row] = await db
    .select()
    .from(entry)
    .where(
      and(
        eq(entry.team, "maintenance"),
        eq(entry.personId, personId),
        eq(entry.elevatorId, elevatorId),
        eq(entry.startOn, day),
        ne(entry.status, "cancelled"),
      ),
    )
    .for("update");
  return row;
}

/** The person's planned visit to a lift closest to `day` within [from, to]. */
export async function selectPlannedVisitNear(
  db: DbExecutor,
  f: { personId: string; elevatorId: string; day: string; from: string; to: string },
): Promise<EntryRow | undefined> {
  const [row] = await db
    .select()
    .from(entry)
    .where(
      and(
        eq(entry.team, "maintenance"),
        eq(entry.personId, f.personId),
        eq(entry.elevatorId, f.elevatorId),
        eq(entry.status, "planned"),
        gte(entry.startOn, f.from),
        lte(entry.startOn, f.to),
      ),
    )
    .orderBy(sql`abs(${entry.startOn} - ${f.day}::date)`, asc(entry.startOn))
    .limit(1)
    .for("update");
  return row;
}

/** Live entries of a team that overlap [from, to], optionally one person's. */
export async function selectWeek(
  db: DbExecutor,
  f: { team: Team; from: string; to: string; personId?: string },
): Promise<EntryRow[]> {
  return db
    .select()
    .from(entry)
    .where(
      and(
        eq(entry.team, f.team),
        lte(entry.startOn, f.to),
        gte(entry.endOn, f.from),
        ne(entry.status, "cancelled"),
        f.personId ? eq(entry.personId, f.personId) : undefined,
      ),
    )
    .orderBy(asc(entry.startOn), asc(entry.createdAt), asc(entry.id))
    .limit(WEEK_LIMIT);
}

/** Live crew entries of a project, oldest first. */
export async function selectCrew(
  db: DbExecutor,
  projectIds: readonly string[],
  endingOnOrAfter?: string,
): Promise<EntryRow[]> {
  if (projectIds.length === 0) return [];
  return db
    .select()
    .from(entry)
    .where(
      and(
        eq(entry.team, "installation"),
        inArray(entry.projectId, [...projectIds]),
        ne(entry.status, "cancelled"),
        endingOnOrAfter ? gte(entry.endOn, endingOnOrAfter) : undefined,
      ),
    )
    .orderBy(asc(entry.startOn), asc(entry.id))
    .limit(500);
}

export async function updateEntryRow(
  db: DbExecutor,
  id: string,
  set: Partial<Pick<EntryRow, "status" | "visitRef" | "visitedAt" | "cancelReason" | "note">>,
  by: string,
  at: Date,
): Promise<void> {
  await db
    .update(entry)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${entry.version} + 1` })
    .where(eq(entry.id, id));
}
