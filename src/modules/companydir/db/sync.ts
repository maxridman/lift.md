import { and, eq, inArray, isNull, lt, ne, not, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { snapshotHasLiveRun } from "./runs";
import {
  activityCode,
  company,
  companyActivity,
  companyChange,
  companyRole,
  snapshot,
} from "./schema";

/**
 * Data access for the weekly register import (companydir module only).
 * Batches stay under Postgres' 65,535 bind parameters.
 */
export type SnapshotRow = typeof snapshot.$inferSelect;
export type CompanyInsert = typeof company.$inferInsert;
export type RoleInsert = typeof companyRole.$inferInsert;
export type ChangeInsert = typeof companyChange.$inferInsert;

export async function findSnapshotBySha(db: DbExecutor, sha: string): Promise<SnapshotRow | null> {
  const [row] = await db.select().from(snapshot).where(eq(snapshot.fileSha256, sha)).limit(1);
  return row ?? null;
}

/**
 * Takes a snapshot row over for a new attempt: only a `failed` row, or one
 * still `running` that started before `staleBefore` and has no run that
 * wrote since then (its worker died; a live run writes every few seconds). The
 * condition is in the UPDATE itself, so two workers can't both take it.
 * Returns false when the row is no longer retryable.
 */
export async function claimSnapshotForRetry(
  db: DbExecutor,
  id: string,
  staleBefore: Date,
  patch: Pick<typeof snapshot.$inferInsert, "source" | "startedBy" | "startedAt">,
): Promise<boolean> {
  const rows = await db
    .update(snapshot)
    .set({
      ...patch,
      outcome: "running",
      snapshotDate: null,
      rowsTotal: null,
      rowsNew: null,
      rowsChanged: null,
      rowsRemoved: null,
      warnings: {},
      rejectReason: null,
      finishedAt: null,
    })
    .where(
      and(
        eq(snapshot.id, id),
        or(
          eq(snapshot.outcome, "failed"),
          and(
            eq(snapshot.outcome, "running"),
            lt(snapshot.startedAt, staleBefore),
            not(snapshotHasLiveRun(staleBefore)),
          ),
        ),
      ),
    )
    .returning({ id: snapshot.id });
  return rows.length > 0;
}

export async function lastAppliedSnapshot(db: DbExecutor): Promise<SnapshotRow | null> {
  const [row] = await db
    .select()
    .from(snapshot)
    .where(eq(snapshot.outcome, "applied"))
    .orderBy(sql`${snapshot.snapshotDate} DESC NULLS LAST, ${snapshot.startedAt} DESC`)
    .limit(1);
  return row ?? null;
}

export async function insertSnapshot(
  db: DbExecutor,
  row: typeof snapshot.$inferInsert,
): Promise<void> {
  await db.insert(snapshot).values(row);
}

export async function updateSnapshot(
  db: DbExecutor,
  id: string,
  patch: Partial<typeof snapshot.$inferInsert>,
): Promise<void> {
  await db.update(snapshot).set(patch).where(eq(snapshot.id, id));
}

export interface ExistingCompany {
  id: string;
  sourceKey: string;
  rowHash: string;
  status: string;
  name: string;
  address: string | null;
  leadersRaw: string | null;
  foundersRaw: string | null;
}

export async function companiesByKeys(
  db: DbExecutor,
  keys: readonly string[],
): Promise<ExistingCompany[]> {
  if (keys.length === 0) return [];
  return db
    .select({
      id: company.id,
      sourceKey: company.sourceKey,
      rowHash: company.rowHash,
      status: company.status,
      name: company.name,
      address: company.address,
      leadersRaw: company.leadersRaw,
      foundersRaw: company.foundersRaw,
    })
    .from(company)
    .where(inArray(company.sourceKey, [...keys]));
}

export async function insertCompanies(
  db: DbExecutor,
  rows: readonly CompanyInsert[],
): Promise<void> {
  if (rows.length > 0) await db.insert(company).values([...rows]);
}

export async function updateCompany(
  db: DbExecutor,
  id: string,
  patch: Partial<CompanyInsert>,
): Promise<void> {
  await db.update(company).set(patch).where(eq(company.id, id));
}

/** Rows whose content didn't change: only the snapshot they were last seen in moves. */
export async function touchCompanies(
  db: DbExecutor,
  ids: readonly string[],
  snapshotId: string,
): Promise<void> {
  if (ids.length > 0) {
    await db
      .update(company)
      .set({ lastSeenSnapshot: snapshotId })
      .where(inArray(company.id, [...ids]));
  }
}

export async function markDuplicateKeys(db: DbExecutor, keys: readonly string[]): Promise<void> {
  if (keys.length > 0) {
    await db
      .update(company)
      .set({ duplicateCode: true })
      .where(inArray(company.sourceKey, [...keys]));
  }
}

export interface OpenRole {
  id: string;
  companyId: string;
  kind: string;
  personName: string;
  roleText: string | null;
  shareBp: number | null;
}

export async function openRolesOf(
  db: DbExecutor,
  companyIds: readonly string[],
): Promise<OpenRole[]> {
  if (companyIds.length === 0) return [];
  return db
    .select({
      id: companyRole.id,
      companyId: companyRole.companyId,
      kind: companyRole.kind,
      personName: companyRole.personName,
      roleText: companyRole.roleText,
      shareBp: companyRole.shareBp,
    })
    .from(companyRole)
    .where(
      and(inArray(companyRole.companyId, [...companyIds]), isNull(companyRole.validToSnapshot)),
    );
}

export async function closeRoles(
  db: DbExecutor,
  ids: readonly string[],
  snapshotId: string,
): Promise<void> {
  if (ids.length > 0) {
    await db
      .update(companyRole)
      .set({ validToSnapshot: snapshotId })
      .where(inArray(companyRole.id, [...ids]));
  }
}

export async function insertRoles(db: DbExecutor, rows: readonly RoleInsert[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 5_000) {
    await db.insert(companyRole).values(rows.slice(i, i + 5_000));
  }
}

export async function replaceActivities(
  db: DbExecutor,
  companyIds: readonly string[],
  rows: readonly { companyId: string; code: string; licensed: boolean }[],
): Promise<void> {
  if (companyIds.length > 0) {
    await db.delete(companyActivity).where(inArray(companyActivity.companyId, [...companyIds]));
  }
  for (let i = 0; i < rows.length; i += 10_000) {
    await db
      .insert(companyActivity)
      .values(rows.slice(i, i + 10_000))
      .onConflictDoNothing();
  }
}

export async function insertChanges(db: DbExecutor, rows: readonly ChangeInsert[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 5_000) {
    await db.insert(companyChange).values(rows.slice(i, i + 5_000));
  }
}

/** Companies not in this file become `removed`; returns them with their old status. */
export async function markMissingRemoved(
  db: DbExecutor,
  snapshotId: string,
): Promise<{ id: string; status: string }[]> {
  const rows = await db
    .select({ id: company.id, status: company.status })
    .from(company)
    .where(and(ne(company.lastSeenSnapshot, snapshotId), ne(company.status, "removed")));
  if (rows.length > 0) {
    for (let i = 0; i < rows.length; i += 10_000) {
      const ids = rows.slice(i, i + 10_000).map((r) => r.id);
      await db
        .update(company)
        .set({ status: "removed", updatedAt: new Date() })
        .where(inArray(company.id, ids));
    }
    await db
      .update(companyRole)
      .set({ validToSnapshot: snapshotId })
      .where(
        and(
          isNull(companyRole.validToSnapshot),
          sql`${companyRole.companyId} IN (SELECT id FROM companydir.company WHERE status = 'removed' AND last_seen_snapshot <> ${snapshotId})`,
        ),
      );
  }
  return rows;
}

export async function replaceActivityCodes(
  db: DbExecutor,
  rows: readonly { licensed: boolean; code: string; version: number; name: string }[],
): Promise<void> {
  await db.delete(activityCode);
  for (let i = 0; i < rows.length; i += 10_000) {
    await db
      .insert(activityCode)
      .values(rows.slice(i, i + 10_000))
      .onConflictDoNothing();
  }
}

/**
 * The newest snapshot that came from a download and counts as seen: not a
 * `failed` one, nor a `running` one older than `staleBefore` whose run went
 * quiet. Those are downloaded and imported again.
 */
export async function lastDownloadedSnapshot(
  db: DbExecutor,
  staleBefore: Date,
): Promise<SnapshotRow | null> {
  const [row] = await db
    .select()
    .from(snapshot)
    .where(
      and(
        sql`${snapshot.source} IS NOT NULL`,
        ne(snapshot.outcome, "failed"),
        or(
          ne(snapshot.outcome, "running"),
          sql`${snapshot.startedAt} >= ${staleBefore}`,
          snapshotHasLiveRun(staleBefore),
        ),
      ),
    )
    .orderBy(sql`${snapshot.startedAt} DESC`)
    .limit(1);
  return row ?? null;
}
