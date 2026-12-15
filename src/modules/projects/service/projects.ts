import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { getClient } from "@/modules/register";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { endOfDayInChisinau, lastDayOfMonth, previousMonth } from "@/platform/dates";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, DomainError, NotFound } from "@/platform/problem";

import {
  completeStage,
  insertProject,
  nextProjectNumber,
  type ProjectEventRow,
  type ProjectRow,
  type ProjectStageRow,
  reopenStage,
  selectProject,
  selectProjectEvents,
  selectProjects,
  selectStages,
  selectCompletedInstallations,
  startStage,
  updateProjectRow,
} from "../db/projects";
import { insertConfiguration } from "../db/configuration";
import { prepaymentGate } from "../engine/configuration";
import type { CrewPolicy, PrepaymentPolicy } from "../ports";
import { advance, changeStatus, type Stage, type StageState, stepBack } from "../engine/stages";
import {
  advanceStageSchema,
  createProjectSchema,
  listProjectsSchema,
  projectHistorySchema,
  projectIdSchema,
  setProjectStatusSchema,
  stepBackStageSchema,
  updateProjectSchema,
} from "../schemas";
import { recordProjectEvent } from "./history";

/**
 * Projects (M4 phase 1, ADR-058): an installation project for one client and
 * building, moving through four fixed stages. Every change writes an audit
 * row and a project history row in the same transaction.
 */
export type Project = ProjectRow;
export type ProjectStage = ProjectStageRow;
export type ProjectEvent = ProjectEventRow;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "projects.read" as const;
const MANAGE = "projects.manage" as const;

class StageRefused extends DomainError {
  constructor(code: string) {
    super({ code, status: 409 });
  }
}

/** The building must belong to the client (register.read; every staff role has it). */
async function assertBuildingOfClient(
  db: Db,
  ctx: ActorContext,
  clientId: string,
  buildingId: string,
) {
  const client = await getClient(db, ctx, clientId);
  if (client.archived) throw new Conflict("client_archived");
  if (!client.buildings.some((b) => b.id === buildingId)) {
    throw new Conflict("building_not_of_client", [
      { path: "buildingId", code: "building_not_of_client" },
    ]);
  }
}

/** A manager must be someone who can see projects. */
async function assertManager(db: Db, ctx: ActorContext, managerId: string | null | undefined) {
  if (!managerId) return;
  const staff = await listStaff(db, ctx, { permission: READ });
  if (!staff.some((s) => s.id === managerId)) {
    throw new Conflict("manager_no_access", [{ path: "managerId", code: "manager_no_access" }]);
  }
}

export const PROJECT_CREATED = "projects.project.created.v1";
export const STAGE_COMPLETED = "projects.stage.completed.v1";

interface NewProject {
  title: string;
  clientId: string;
  buildingId: string;
  managerId?: string | null;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  description?: string | null;
  /** Set when the project comes from an approved offer (M6 phase 6). */
  salesContractId?: string | null;
}

/**
 * Inserts a project with its four stages, audit, history and the created
 * event, inside the caller's transaction. The caller has checked the site
 * and the manager.
 */
export async function insertNewProject(
  tx: Tx,
  ctx: ActorContext,
  by: string,
  data: NewProject,
  at: Date,
): Promise<{ id: string; number: string }> {
  const id = newId();
  const number = await nextProjectNumber(tx);
  const row = {
    id,
    number,
    title: data.title,
    clientId: data.clientId,
    buildingId: data.buildingId,
    managerId: data.managerId ?? null,
    currentStage: "configuration" as const,
    status: "active" as const,
    plannedStart: data.plannedStart ?? null,
    plannedEnd: data.plannedEnd ?? null,
    description: data.description ?? null,
    salesContractId: data.salesContractId ?? null,
    createdBy: by,
    createdAt: at,
    updatedBy: by,
    updatedAt: at,
  };
  await insertProject(tx, row, [newId(), newId(), newId(), newId()], at);
  // Shaft Construction, Installation Design and the CTSiC and INST permits (ADR-080).
  await insertConfiguration(
    tx,
    id,
    { steps: [newId(), newId()], permits: [newId(), newId()] },
    by,
    at,
  );
  await recordAudit(tx, ctx, {
    action: "projects.project.create",
    entityType: "project",
    entityId: id,
    before: null,
    after: {
      number,
      title: row.title,
      clientId: row.clientId,
      buildingId: row.buildingId,
      managerId: row.managerId,
      salesContractId: row.salesContractId,
    },
  });
  await recordProjectEvent(tx, ctx, {
    projectId: id,
    type: "project.created",
    data: { number, title: row.title },
    at,
  });
  await emit(tx, ctx, {
    type: PROJECT_CREATED,
    aggregateType: "project",
    aggregateId: id,
    payload: {
      projectId: id,
      clientId: row.clientId,
      buildingId: row.buildingId,
      ...(row.salesContractId ? { salesContractId: row.salesContractId } : {}),
    },
  });
  return { id, number };
}

export async function createProject(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createProjectSchema>,
  deps: Deps = {},
): Promise<{ id: string; number: string }> {
  authorize(ctx, MANAGE);
  const data = createProjectSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  await assertBuildingOfClient(db, ctx, data.clientId, data.buildingId);
  await assertManager(db, ctx, data.managerId);
  const at = clock(deps);
  return db.transaction((tx) => insertNewProject(tx, ctx, by, data, at));
}

/** Locks the project and checks the version the person edited. */
async function lockForChange(tx: Parameters<Parameters<Db["transaction"]>[0]>[0], id: string) {
  const row = await selectProject(tx, id, { lock: true });
  if (!row) throw new NotFound();
  return row;
}

export async function updateProject(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateProjectSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = updateProjectSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  await assertManager(db, ctx, data.managerId);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const old = await lockForChange(tx, data.id);
    if (old.version !== data.version) throw new Conflict("stale_project");
    if (old.status === "cancelled" || old.status === "completed") {
      throw new StageRefused("project_not_active");
    }
    const after = {
      title: data.title,
      managerId: data.managerId ?? null,
      plannedStart: data.plannedStart ?? null,
      plannedEnd: data.plannedEnd ?? null,
      description: data.description,
    };
    const before = {
      title: old.title,
      managerId: old.managerId,
      plannedStart: old.plannedStart,
      plannedEnd: old.plannedEnd,
      description: old.description,
    };
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
      (k) => after[k] !== before[k],
    );
    if (changed.length === 0) return;
    await updateProjectRow(tx, old.id, after, by, at);
    await recordAudit(tx, ctx, {
      action: "projects.project.update",
      entityType: "project",
      entityId: old.id,
      before: Object.fromEntries(changed.map((k) => [k, before[k]])),
      after: Object.fromEntries(changed.map((k) => [k, after[k]])),
    });
    await recordProjectEvent(tx, ctx, {
      projectId: old.id,
      type: "project.updated",
      data: { fields: changed },
      at,
    });
  });
}

function stateOf(row: ProjectRow): StageState {
  return { stage: row.currentStage as Stage, status: row.status as StageState["status"] };
}

/** Who may let a project leave Configuration before its prepayment is paid (ADR-080). */
export const PREPAYMENT_OVERRIDE = "billing.statement.generate" as const;

export interface AdvanceDeps extends Deps {
  /** Required: a project from a sales contract waits for its prepayment. */
  prepayment: PrepaymentPolicy;
  /** Required: Procurement > Installation waits for an assigned installer (ADR-081). */
  crew: CrewPolicy;
}

/** A project's prepayment, `null` when it has none (for the project page). */
export async function getProjectPrepayment(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof projectIdSchema>,
  deps: Pick<AdvanceDeps, "prepayment">,
): Promise<{ requiredBani: bigint; paidBani: bigint } | null> {
  authorize(ctx, READ);
  const { id } = projectIdSchema.parse(input);
  const row = await selectProject(db, id);
  if (!row) throw new NotFound();
  return row.salesContractId ? deps.prepayment.prepaymentOf(db, row.salesContractId) : null;
}

export async function advanceStage(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof advanceStageSchema>,
  deps: AdvanceDeps,
): Promise<{ stage: Stage; status: string }> {
  authorize(ctx, MANAGE);
  const data = advanceStageSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const old = await lockForChange(tx, data.id);
    const move = advance(stateOf(old), data.from);
    if (!move.ok) throw new StageRefused(move.code);
    // Procurement > Installation waits for an installer on the roster (ADR-081).
    if (old.currentStage === "procurement" && !(await deps.crew.hasCrew(tx, old.id, at))) {
      throw new StageRefused("crew_required");
    }
    // Configuration > Ordering waits for the prepayment (ADR-080).
    let overridden = false;
    if (old.currentStage === "configuration" && old.salesContractId) {
      const prepayment = await deps.prepayment.prepaymentOf(tx, old.salesContractId);
      const gate = prepaymentGate(prepayment, {
        mayOverride: can(ctx, PREPAYMENT_OVERRIDE),
        reason: data.reason ?? null,
      });
      if (!gate.ok) {
        throw gate.code === "prepayment_override_forbidden"
          ? new DomainError({ code: gate.code, status: 403 })
          : new StageRefused(gate.code);
      }
      overridden = gate.overridden;
    }
    await updateProjectRow(
      tx,
      old.id,
      { currentStage: move.state.stage, status: move.state.status, statusReason: null },
      by,
      at,
    );
    if (move.completed) await completeStage(tx, old.id, move.completed, by, at);
    if (move.started) await startStage(tx, old.id, move.started, at);
    await recordAudit(tx, ctx, {
      action: "projects.project.stage_advance",
      entityType: "project",
      entityId: old.id,
      before: { stage: old.currentStage, status: old.status },
      after: {
        stage: move.state.stage,
        status: move.state.status,
        prepaymentOverridden: overridden,
      },
      ...(overridden ? { reason: data.reason ?? undefined } : {}),
    });
    await recordProjectEvent(tx, ctx, {
      projectId: old.id,
      type: move.state.status === "completed" ? "project.completed" : "stage.advanced",
      data: { from: old.currentStage, to: move.state.stage },
      at,
    });
    if (overridden) {
      await recordProjectEvent(tx, ctx, {
        projectId: old.id,
        type: "prepayment.overridden",
        data: { reason: data.reason ?? "" },
        at,
      });
    }
    if (move.completed) {
      await emit(tx, ctx, {
        type: STAGE_COMPLETED,
        aggregateType: "project",
        aggregateId: old.id,
        payload: {
          projectId: old.id,
          stage: move.completed,
          projectCompleted: move.state.status === "completed",
        },
      });
    }
    return { stage: move.state.stage, status: move.state.status };
  });
}

export async function stepBackStage(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof stepBackStageSchema>,
  deps: Deps = {},
): Promise<{ stage: Stage; status: string }> {
  authorize(ctx, MANAGE);
  const data = stepBackStageSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const old = await lockForChange(tx, data.id);
    const move = stepBack(stateOf(old), data.from);
    if (!move.ok) throw new StageRefused(move.code);
    await updateProjectRow(
      tx,
      old.id,
      { currentStage: move.state.stage, status: move.state.status, statusReason: null },
      by,
      at,
    );
    if (move.reopened) await reopenStage(tx, old.id, move.reopened);
    await recordAudit(tx, ctx, {
      action: "projects.project.stage_back",
      entityType: "project",
      entityId: old.id,
      before: { stage: old.currentStage, status: old.status },
      after: { stage: move.state.stage, status: move.state.status },
      reason: data.reason,
    });
    await recordProjectEvent(tx, ctx, {
      projectId: old.id,
      type: "stage.reopened",
      data: { from: old.currentStage, to: move.state.stage, reason: data.reason },
      at,
    });
    return { stage: move.state.stage, status: move.state.status };
  });
}

export async function setProjectStatus(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setProjectStatusSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = setProjectStatusSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const old = await lockForChange(tx, data.id);
    const check = changeStatus(old.status as StageState["status"], data.status);
    if (!check.ok) throw new StageRefused(check.code);
    await updateProjectRow(tx, old.id, { status: data.status, statusReason: data.reason }, by, at);
    await recordAudit(tx, ctx, {
      action: "projects.project.status",
      entityType: "project",
      entityId: old.id,
      before: { status: old.status },
      after: { status: data.status },
      reason: data.reason ?? undefined,
    });
    await recordProjectEvent(tx, ctx, {
      projectId: old.id,
      type: "project.status_changed",
      data: { from: old.status, to: data.status, reason: data.reason },
      at,
    });
  });
}

export async function listProjects(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listProjectsSchema> = {},
): Promise<Project[]> {
  authorize(ctx, READ);
  return selectProjects(db, listProjectsSchema.parse(input));
}

export async function getProject(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof projectIdSchema>,
): Promise<{ project: Project; stages: ProjectStage[] }> {
  authorize(ctx, READ);
  const { id } = projectIdSchema.parse(input);
  const row = await selectProject(db, id);
  if (!row) throw new NotFound();
  return { project: row, stages: await selectStages(db, id) };
}

export async function listProjectHistory(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof projectHistorySchema>,
): Promise<ProjectEvent[]> {
  authorize(ctx, READ);
  const data = projectHistorySchema.parse(input);
  if (!(await selectProject(db, data.id))) throw new NotFound();
  return selectProjectEvents(db, data.id, { before: data.before, limit: data.limit });
}

export interface CompletedInstallation {
  projectId: string;
  number: string;
  title: string;
  completedAt: Date;
  assigneeIds: string[];
}

const completedInstallationsSchema = z.object({
  month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])-01$/),
  projectIds: z.array(z.uuid()).max(500).optional(),
});

/**
 * Installation projects whose installation stage was completed in a month
 * (Chișinău time), with the installation tasks' assignees: payroll credits
 * the bonus for them (M8, ADR-061).
 */
export async function listCompletedInstallations(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof completedInstallationsSchema>,
): Promise<CompletedInstallation[]> {
  authorize(ctx, READ);
  const data = completedInstallationsSchema.parse(input);
  const rows = await selectCompletedInstallations(db, {
    from: endOfDayInChisinau(lastDayOfMonth(previousMonth(data.month.slice(0, 7)))),
    to: endOfDayInChisinau(lastDayOfMonth(data.month.slice(0, 7))),
    projectIds: data.projectIds,
  });
  return rows.map(({ id, ...rest }) => ({ projectId: id, ...rest }));
}
