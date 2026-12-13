import { and, desc, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { company, companyChange, snapshot } from "./schema";

/**
 * Read models for the client watch and the import report (plan step 7,
 * companydir module only).
 */
export type SnapshotRow = typeof snapshot.$inferSelect;

/** The newest import runs, newest first (every outcome). */
export async function selectSnapshots(db: DbExecutor, limit: number): Promise<SnapshotRow[]> {
  return db
    .select()
    .from(snapshot)
    .orderBy(desc(snapshot.startedAt), desc(snapshot.id))
    .limit(limit);
}

/** Ids and dates of the newest `limit` applied snapshots. */
export async function selectRecentApplied(
  db: DbExecutor,
  limit: number,
): Promise<{ id: string; snapshotDate: string | null }[]> {
  return db
    .select({ id: snapshot.id, snapshotDate: snapshot.snapshotDate })
    .from(snapshot)
    .where(eq(snapshot.outcome, "applied"))
    .orderBy(sql`${snapshot.snapshotDate} DESC NULLS LAST, ${snapshot.startedAt} DESC`)
    .limit(limit);
}

export interface ChangeRow {
  companyId: string;
  idno: string | null;
  name: string;
  status: string;
  snapshotId: string;
  kind: string;
  oldValue: unknown;
  newValue: unknown;
}

/** Changes of the given kinds in the given snapshots, for companies with these IDNOs. */
export async function selectChanges(
  db: DbExecutor,
  input: { idnos: readonly string[]; snapshotIds: readonly string[]; kinds: readonly string[] },
): Promise<ChangeRow[]> {
  if (input.idnos.length === 0 || input.snapshotIds.length === 0) return [];
  return db
    .select({
      companyId: company.id,
      idno: company.idno,
      name: company.name,
      status: sql<string>`${company.status}::text`,
      snapshotId: companyChange.snapshotId,
      kind: sql<string>`${companyChange.kind}::text`,
      oldValue: companyChange.oldValue,
      newValue: companyChange.newValue,
    })
    .from(companyChange)
    .innerJoin(company, eq(company.id, companyChange.companyId))
    .where(
      and(
        inArray(company.idno, [...input.idnos]),
        inArray(companyChange.snapshotId, [...input.snapshotIds]),
        inArray(sql`${companyChange.kind}::text`, [...input.kinds]),
      ),
    )
    .orderBy(company.idno, companyChange.kind);
}
