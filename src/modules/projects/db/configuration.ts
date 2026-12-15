import { and, asc, eq, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { DEFAULT_PERMITS, STEP_KINDS, type StepKind } from "../engine/configuration";
import { permit, projectStep } from "./schema";

/** Data access for configuration steps and permits (CRM revision 2 PR B, ADR-080). */

export type ProjectStepRow = typeof projectStep.$inferSelect;
export type PermitRow = typeof permit.$inferSelect;

/** Both steps and the default permits of a new project, in its creating transaction. */
export async function insertConfiguration(
  tx: Tx,
  projectId: string,
  ids: { steps: readonly string[]; permits: readonly string[] },
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .insert(projectStep)
    .values(STEP_KINDS.map((kind, i) => ({ id: ids.steps[i]!, projectId, kind })));
  await tx.insert(permit).values(
    DEFAULT_PERMITS.map((authority, i) => ({
      id: ids.permits[i]!,
      projectId,
      authority,
      createdBy: by,
      // One millisecond apart, so the board keeps CTSiC before INST.
      createdAt: new Date(at.getTime() + i),
      updatedBy: by,
      updatedAt: at,
    })),
  );
}

/** A project's steps in their fixed order (Shaft Construction, then Installation Design). */
export async function selectSteps(db: DbExecutor, projectId: string): Promise<ProjectStepRow[]> {
  const rows = await db.select().from(projectStep).where(eq(projectStep.projectId, projectId));
  const order = (kind: string) => STEP_KINDS.indexOf(kind as StepKind);
  return rows.toSorted((a, b) => order(a.kind) - order(b.kind));
}

export async function selectStep(
  tx: Tx,
  projectId: string,
  kind: StepKind,
): Promise<ProjectStepRow | undefined> {
  const [row] = await tx
    .select()
    .from(projectStep)
    .where(and(eq(projectStep.projectId, projectId), eq(projectStep.kind, kind)))
    .for("update");
  return row;
}

export async function updateStepRow(
  tx: Tx,
  id: string,
  status: string,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(projectStep)
    .set({ status, version: sql`${projectStep.version} + 1`, updatedBy: by, updatedAt: at })
    .where(eq(projectStep.id, id));
}

export async function insertPermit(tx: Tx, row: typeof permit.$inferInsert): Promise<void> {
  await tx.insert(permit).values(row);
}

export async function selectPermit(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<PermitRow | undefined> {
  const query = db.select().from(permit).where(eq(permit.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

/** A project's permits in the order they were added (cancelled ones too). */
export async function selectPermits(db: DbExecutor, projectId: string): Promise<PermitRow[]> {
  return db
    .select()
    .from(permit)
    .where(eq(permit.projectId, projectId))
    .orderBy(asc(permit.createdAt), asc(permit.id))
    .limit(200);
}

export async function updatePermitRow(
  tx: Tx,
  id: string,
  set: Partial<
    Pick<
      PermitRow,
      | "authorityName"
      | "status"
      | "responsibleId"
      | "submittedOn"
      | "documentNumber"
      | "receivedOn"
      | "notes"
      | "cancelReason"
    >
  >,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(permit)
    .set({ ...set, version: sql`${permit.version} + 1`, updatedBy: by, updatedAt: at })
    .where(eq(permit.id, id));
}
