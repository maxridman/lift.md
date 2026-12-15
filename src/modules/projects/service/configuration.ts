import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { assertAttachable } from "@/modules/documents";
import { listStaff } from "@/modules/identity";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { type Db, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, DomainError, NotFound } from "@/platform/problem";

import {
  insertPermit,
  type PermitRow,
  type ProjectStepRow,
  selectPermit,
  selectPermits,
  selectStep,
  selectSteps,
  updatePermitRow,
  updateStepRow,
} from "../db/configuration";
import { type ProjectRow, selectProject } from "../db/projects";
import { insertProjectFiles } from "../db/tasks";
import {
  designDone,
  movePermit as checkPermitMove,
  type PermitStatus,
} from "../engine/configuration";
import {
  addPermitSchema,
  attachPermitFilesSchema,
  cancelPermitSchema,
  movePermitSchema,
  projectIdSchema,
  setStepSchema,
  updatePermitSchema,
} from "../schemas";
import { recordProjectEvent } from "./history";
import { PROJECT_FILES } from "./tasks";

/**
 * Configuration steps and the Permits board (CRM revision 2 PR B, ADR-080).
 * Shaft Construction and Installation Design are tracked inside the
 * Configuration stage; Installation Design is done only when every permit is
 * approved or cancelled. Project managers (`projects.manage`) change them;
 * every change writes an audit row and a project history row.
 */
export type ProjectStep = ProjectStepRow;
export type Permit = PermitRow;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "projects.read" as const;
const MANAGE = "projects.manage" as const;

class Refused extends DomainError {
  constructor(code: string) {
    super({ code, status: 409 });
  }
}

async function lockOpenProject(tx: Tx, id: string): Promise<ProjectRow> {
  const row = await selectProject(tx, id, { lock: true });
  if (!row) throw new NotFound();
  if (row.status !== "active" && row.status !== "on_hold") throw new Conflict("project_not_active");
  return row;
}

/** Locks the permit's project, then the permit (lock order project, permit). */
async function lockPermit(tx: Tx, id: string, version?: number): Promise<PermitRow> {
  const found = await selectPermit(tx, id);
  if (!found) throw new NotFound();
  await lockOpenProject(tx, found.projectId);
  const row = await selectPermit(tx, id, { lock: true });
  if (!row) throw new NotFound();
  if (version !== undefined && row.version !== version) throw new Conflict("stale_permit");
  return row;
}

/** The person responsible must be someone who can see projects. */
async function assertResponsible(tx: Tx, ctx: ActorContext, id: string | null) {
  if (!id) return;
  const staff = await listStaff(tx, ctx, { permission: READ });
  if (!staff.some((s) => s.id === id)) {
    throw new Conflict("responsible_no_access", [
      { path: "responsibleId", code: "responsible_no_access" },
    ]);
  }
}

const label = (p: Pick<PermitRow, "authority" | "authorityName">) =>
  p.authority === "other" ? (p.authorityName ?? "other") : p.authority;

const settled = async (tx: Tx, projectId: string) =>
  designDone(
    (await selectPermits(tx, projectId)).map((p) => ({ status: p.status as PermitStatus })),
  );

/* Reads. */

export interface Configuration {
  steps: ProjectStep[];
  permits: Permit[];
}

/** A project's steps and permits (cancelled permits included); files come with listProjectFiles. */
export async function getConfiguration(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof projectIdSchema>,
): Promise<Configuration> {
  authorize(ctx, READ);
  const { id } = projectIdSchema.parse(input);
  if (!(await selectProject(db, id))) throw new NotFound();
  const [steps, permits] = await Promise.all([selectSteps(db, id), selectPermits(db, id)]);
  return { steps, permits };
}

/* Steps. */

export async function setStepStatus(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setStepSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = setStepSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    await lockOpenProject(tx, data.projectId);
    const step = await selectStep(tx, data.projectId, data.kind);
    if (!step) throw new NotFound();
    if (step.version !== data.version) throw new Conflict("stale_step");
    if (step.status === data.status) return;
    if (data.kind === "installation_design" && data.status === "done") {
      const verdict = await settled(tx, data.projectId);
      if (!verdict.ok) throw new Refused(verdict.code);
    }
    await updateStepRow(tx, step.id, data.status, by, at);
    await recordAudit(tx, ctx, {
      action: "projects.step.set",
      entityType: "project",
      entityId: data.projectId,
      before: { kind: step.kind, status: step.status },
      after: { kind: step.kind, status: data.status },
    });
    await recordProjectEvent(tx, ctx, {
      projectId: data.projectId,
      type: "step.changed",
      data: { kind: step.kind, from: step.status, to: data.status },
      at,
    });
  });
}

/** A permit that is no longer settled reopens a done Installation Design. */
async function reopenDesignIfUnsettled(
  tx: Tx,
  ctx: ActorContext,
  projectId: string,
  by: string,
  at: Date,
) {
  const step = await selectStep(tx, projectId, "installation_design");
  if (!step || step.status !== "done") return;
  if ((await settled(tx, projectId)).ok) return;
  await updateStepRow(tx, step.id, "in_progress", by, at);
  await recordAudit(tx, ctx, {
    action: "projects.step.set",
    entityType: "project",
    entityId: projectId,
    before: { kind: step.kind, status: "done" },
    after: { kind: step.kind, status: "in_progress" },
  });
  await recordProjectEvent(tx, ctx, {
    projectId,
    type: "step.changed",
    data: { kind: step.kind, from: "done", to: "in_progress" },
    at,
  });
}

/* Permits. */

export async function addPermit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addPermitSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, MANAGE);
  const data = addPermitSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  return mapPermitConflicts(() =>
    db.transaction(async (tx) => {
      await lockOpenProject(tx, data.projectId);
      await assertResponsible(tx, ctx, data.responsibleId);
      const id = newId();
      const row = {
        id,
        projectId: data.projectId,
        authority: data.authority,
        authorityName: data.authorityName,
        responsibleId: data.responsibleId,
        submittedOn: data.submittedOn,
        documentNumber: data.documentNumber,
        receivedOn: data.receivedOn,
        notes: data.notes,
        createdBy: by,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      };
      await insertPermit(tx, row);
      await reopenDesignIfUnsettled(tx, ctx, data.projectId, by, at);
      await recordAudit(tx, ctx, {
        action: "projects.permit.add",
        entityType: "project",
        entityId: data.projectId,
        before: null,
        after: { permitId: id, authority: data.authority, authorityName: data.authorityName },
      });
      await recordProjectEvent(tx, ctx, {
        projectId: data.projectId,
        type: "permit.added",
        data: { permitId: id, authority: label(row) },
        at,
      });
      return { id };
    }),
  );
}

/** A second live CTSiC or INST permit on one project. */
async function mapPermitConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23505" && pg.constraint === "permit_authority_live_uq") {
      throw new Conflict("permit_exists", [{ path: "authority", code: "permit_exists" }]);
    }
    throw error;
  }
}

export async function updatePermit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updatePermitSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = updatePermitSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const old = await lockPermit(tx, data.id, data.version);
    if (old.status === "cancelled") throw new Refused("permit_cancelled");
    if (old.authority === "other" && !data.authorityName) {
      throw new Conflict("authority_name_required", [
        { path: "authorityName", code: "errors.required" },
      ]);
    }
    await assertResponsible(tx, ctx, data.responsibleId);
    const set = {
      authorityName: old.authority === "other" ? data.authorityName : null,
      responsibleId: data.responsibleId,
      submittedOn: data.submittedOn,
      documentNumber: data.documentNumber,
      receivedOn: data.receivedOn,
      notes: data.notes,
    };
    await updatePermitRow(tx, old.id, set, by, at);
    await recordAudit(tx, ctx, {
      action: "projects.permit.update",
      entityType: "project",
      entityId: old.projectId,
      before: {
        permitId: old.id,
        authorityName: old.authorityName,
        responsibleId: old.responsibleId,
        submittedOn: old.submittedOn,
        documentNumber: old.documentNumber,
        receivedOn: old.receivedOn,
        notes: old.notes,
      },
      after: { permitId: old.id, ...set },
    });
    await recordProjectEvent(tx, ctx, {
      projectId: old.projectId,
      type: "permit.updated",
      data: { permitId: old.id, authority: label(old) },
      at,
    });
  });
}

/** Moves a permit card to another column; Submitted and Approved fill an empty date with today. */
export async function movePermit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof movePermitSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = movePermitSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  const today = todayInChisinau(at);
  await db.transaction(async (tx) => {
    const old = await lockPermit(tx, data.id, data.version);
    const verdict = checkPermitMove(old.status as PermitStatus, data.status);
    if (!verdict.ok) throw new Refused(verdict.code);
    const reached = data.status === "submitted" || data.status === "approved";
    // Today is filled in only where it keeps submitted on or before received.
    const submittedOn =
      old.submittedOn ?? (reached && (!old.receivedOn || today <= old.receivedOn) ? today : null);
    const receivedOn =
      old.receivedOn ??
      (data.status === "approved" && (!submittedOn || submittedOn <= today) ? today : null);
    await updatePermitRow(tx, old.id, { status: data.status, submittedOn, receivedOn }, by, at);
    await reopenDesignIfUnsettled(tx, ctx, old.projectId, by, at);
    await recordAudit(tx, ctx, {
      action: "projects.permit.move",
      entityType: "project",
      entityId: old.projectId,
      before: { permitId: old.id, status: old.status },
      after: { permitId: old.id, status: data.status },
    });
    await recordProjectEvent(tx, ctx, {
      projectId: old.projectId,
      type: "permit.moved",
      data: { permitId: old.id, authority: label(old), from: old.status, to: data.status },
      at,
    });
  });
}

export async function cancelPermit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof cancelPermitSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = cancelPermitSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const old = await lockPermit(tx, data.id, data.version);
    if (old.status === "cancelled") throw new Refused("permit_cancelled");
    await updatePermitRow(tx, old.id, { status: "cancelled", cancelReason: data.reason }, by, at);
    await recordAudit(tx, ctx, {
      action: "projects.permit.cancel",
      entityType: "project",
      entityId: old.projectId,
      before: { permitId: old.id, status: old.status },
      after: { permitId: old.id, status: "cancelled" },
      reason: data.reason,
    });
    await recordProjectEvent(tx, ctx, {
      projectId: old.projectId,
      type: "permit.cancelled",
      data: { permitId: old.id, authority: label(old), reason: data.reason },
      at,
    });
  });
}

/** Files (the application, the scanned aviz) on a permit. */
export async function attachPermitFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof attachPermitFilesSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = attachPermitFilesSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  const fileIds = [...new Set(data.fileIds)];
  try {
    await db.transaction(async (tx) => {
      const p = await lockPermit(tx, data.permitId);
      if (p.status === "cancelled") throw new Refused("permit_cancelled");
      await assertAttachable(tx, ctx, { fileIds }, PROJECT_FILES);
      await insertProjectFiles(
        tx,
        fileIds.map((fileId) => ({
          fileId,
          projectId: p.projectId,
          permitId: p.id,
          createdBy: by,
          createdAt: at,
        })),
      );
      await recordAudit(tx, ctx, {
        action: "projects.permit.files",
        entityType: "project",
        entityId: p.projectId,
        before: null,
        after: { permitId: p.id, fileIds },
      });
      await recordProjectEvent(tx, ctx, {
        projectId: p.projectId,
        type: "permit.files",
        data: { permitId: p.id, authority: label(p), count: fileIds.length },
        at,
      });
    });
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23505" && pg.constraint === "project_file_pkey") {
      throw new Conflict("file_already_attached");
    }
    throw error;
  }
}
