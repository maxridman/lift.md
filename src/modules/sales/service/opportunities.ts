import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { getClient } from "@/modules/register";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import type { JsonObject } from "@/platform/json";
import { newId } from "@/platform/ids";
import { Conflict, DomainError, NotFound } from "@/platform/problem";

import {
  closeGap,
  countColumn,
  insertOpportunity,
  lockBoard,
  nextOpportunityNumber,
  type OpportunityEventRow,
  type OpportunityRow,
  openGap,
  selectBoard,
  selectClientOpportunities,
  selectOpportunity,
  selectOpportunityEvents,
  updateOpportunityRow,
} from "../db/opportunities";
import { countElevatorSpecs } from "../db/specs";
import { leadTitle } from "../engine/lead";
import {
  checkLose,
  checkMove,
  checkQualify,
  isOpen,
  needsClient,
  type OpportunityStage,
  reopenTo,
} from "../engine/pipeline";
import {
  boardSchema,
  clientOpportunitiesSchema,
  createLeadSchema,
  markLostSchema,
  moveOpportunitySchema,
  opportunityHistorySchema,
  opportunityIdSchema,
  qualifyOpportunitySchema,
  reopenOpportunitySchema,
  updateOpportunitySchema,
} from "../schemas";
import { recordOpportunityEvent } from "./history";

/**
 * Opportunities on the sales board (M6 phase 1, ADR-059). A lead is an
 * opportunity in the first column. Every change writes an audit row and an
 * opportunity history row in the same transaction; column order changes run
 * under the board lock.
 */
export type Opportunity = OpportunityRow;
export type OpportunityEvent = OpportunityEventRow;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "sales.read" as const;
const WRITE = "sales.write" as const;

class PipelineRefused extends DomainError {
  constructor(code: string) {
    super({ code, status: 409 });
  }
}

/**
 * The building must belong to the client (register.read; every staff role has
 * it). Returns who and where, for a title left empty.
 */
export async function assertBuildingOfClient(
  db: Db,
  ctx: ActorContext,
  clientId: string,
  buildingId: string,
): Promise<{ name: string; place: string }> {
  const client = await getClient(db, ctx, clientId);
  if (client.archived) throw new Conflict("client_archived");
  const building = client.buildings.find((b) => b.id === buildingId);
  if (!building) {
    throw new Conflict("building_not_of_client", [
      { path: "buildingId", code: "building_not_of_client" },
    ]);
  }
  return { name: client.shortName ?? client.legalName, place: building.addressLine };
}

/** The title given, or one made from the name and the place (CRM revision 2). */
function titleOf(
  title: string | null,
  prospectName: string | null,
  site: { name: string; place: string } | null,
): string {
  if (title) return title;
  return leadTitle(prospectName ?? site?.name ?? "", site?.place ?? null);
}

/** An owner must be someone who works on sales. */
async function assertOwner(db: DbExecutor, ctx: ActorContext, ownerId: string) {
  const staff = await listStaff(db, ctx, { permission: WRITE });
  if (!staff.some((s) => s.id === ownerId)) {
    throw new Conflict("owner_no_access", [{ path: "ownerId", code: "owner_no_access" }]);
  }
}

/** What the audit row keeps of an opportunity (bani as text: JSON has no bigint). */
function auditView(o: {
  title: string;
  stage: string;
  clientId: string | null;
  buildingId: string | null;
  ownerId: string;
  prospectName: string | null;
  source: string;
  projectStage: string | null;
  buildingStage: string | null;
  estimatedBani: bigint | null;
}): JsonObject {
  return {
    title: o.title,
    stage: o.stage,
    clientId: o.clientId,
    buildingId: o.buildingId,
    ownerId: o.ownerId,
    prospectName: o.prospectName,
    source: o.source,
    projectStage: o.projectStage,
    buildingStage: o.buildingStage,
    estimatedBani: o.estimatedBani === null ? null : o.estimatedBani.toString(),
  };
}

export async function lockOpportunity(tx: Tx, id: string): Promise<OpportunityRow> {
  const row = await selectOpportunity(tx, id, { lock: true });
  if (!row) throw new NotFound();
  return row;
}

/** Moves a row to the end of another column (board lock held). */
export async function toColumnEnd(tx: Tx, old: OpportunityRow, stage: OpportunityStage) {
  await closeGap(tx, old.stage as OpportunityStage, old.position);
  return countColumn(tx, stage);
}

export async function createLead(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createLeadSchema>,
  deps: Deps = {},
): Promise<{ id: string; number: string }> {
  authorize(ctx, WRITE);
  const data = createLeadSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const ownerId = data.ownerId ?? by;
  const site =
    data.clientId && data.buildingId
      ? await assertBuildingOfClient(db, ctx, data.clientId, data.buildingId)
      : null;
  if (ownerId !== by) await assertOwner(db, ctx, ownerId);
  const id = newId();
  const at = clock(deps);
  const number = await db.transaction(async (tx) => {
    await lockBoard(tx);
    const number = await nextOpportunityNumber(tx);
    const row = {
      id,
      number,
      title: titleOf(data.title, data.prospectName, site),
      stage: "lead" as const,
      position: await countColumn(tx, "lead"),
      prospectName: data.prospectName,
      prospectPhone: data.prospectPhone,
      prospectEmail: data.prospectEmail,
      source: data.source,
      projectStage: data.projectStage,
      buildingStage: data.buildingStage,
      clientId: data.clientId ?? null,
      buildingId: data.buildingId ?? null,
      ownerId,
      estimatedBani: data.estimatedBani,
      notes: data.notes,
      createdBy: by,
      createdAt: at,
      updatedBy: by,
      updatedAt: at,
    };
    await insertOpportunity(tx, row);
    await recordAudit(tx, ctx, {
      action: "sales.opportunity.create",
      entityType: "opportunity",
      entityId: id,
      before: null,
      after: { number, ...auditView(row) },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: id,
      type: "opportunity.created",
      data: { number, title: row.title },
      at,
    });
    return number;
  });
  return { id, number };
}

/** Edits the details; the stage changes only through moves. */
export async function updateOpportunity(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateOpportunitySchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = updateOpportunitySchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const site =
    data.clientId && data.buildingId
      ? await assertBuildingOfClient(db, ctx, data.clientId, data.buildingId)
      : null;
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const old = await lockOpportunity(tx, data.id);
    if (old.version !== data.version) throw new Conflict("stale_opportunity");
    if (!isOpen(old.stage as OpportunityStage)) throw new PipelineRefused("opportunity_closed");
    // A client once set stays from Qualified on (an offer was priced for its building).
    const keepsClient = old.stage !== "lead" && old.clientId !== null;
    if ((needsClient(old.stage as OpportunityStage) || keepsClient) && !data.clientId) {
      throw new Conflict("client_required", [{ path: "clientId", code: "client_required" }]);
    }
    const ownerId = data.ownerId ?? old.ownerId;
    if (ownerId !== old.ownerId) await assertOwner(tx, ctx, ownerId);
    const set = {
      title: titleOf(data.title, data.prospectName, site),
      prospectName: data.prospectName,
      prospectPhone: data.prospectPhone,
      prospectEmail: data.prospectEmail,
      source: data.source,
      projectStage: data.projectStage,
      buildingStage: data.buildingStage,
      clientId: data.clientId ?? null,
      buildingId: data.buildingId ?? null,
      ownerId,
      estimatedBani: data.estimatedBani,
      notes: data.notes,
    };
    await updateOpportunityRow(tx, old.id, set, by, at);
    const before = auditView(old);
    const after = auditView({ ...old, ...set });
    await recordAudit(tx, ctx, {
      action: "sales.opportunity.update",
      entityType: "opportunity",
      entityId: old.id,
      before,
      after,
    });
    const changed = Object.keys(after).filter(
      (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
    );
    if (old.notes !== set.notes) changed.push("notes");
    if (old.prospectPhone !== set.prospectPhone || old.prospectEmail !== set.prospectEmail) {
      changed.push("contacts");
    }
    if (changed.length) {
      await recordOpportunityEvent(tx, ctx, {
        opportunityId: old.id,
        type: "opportunity.updated",
        data: { fields: changed },
        at,
      });
    }
  });
}

/**
 * A lead gets its client and building and moves to the end of Qualified; a
 * prospect's opportunity in Offer gets them and stays in Offer (ADR-082).
 */
export async function qualifyOpportunity(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof qualifyOpportunitySchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = qualifyOpportunitySchema.parse(input);
  const by = actingUser(ctx, WRITE);
  await assertBuildingOfClient(db, ctx, data.clientId, data.buildingId);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    await lockBoard(tx);
    const old = await lockOpportunity(tx, data.id);
    if (old.version !== data.version) throw new Conflict("stale_opportunity");
    const check = checkQualify({
      stage: old.stage as OpportunityStage,
      hasClient: old.clientId !== null,
    });
    if (!check.ok) throw new PipelineRefused(check.code);
    const position =
      check.stage === old.stage ? old.position : await toColumnEnd(tx, old, check.stage);
    await updateOpportunityRow(
      tx,
      old.id,
      { stage: check.stage, position, clientId: data.clientId, buildingId: data.buildingId },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "sales.opportunity.qualify",
      entityType: "opportunity",
      entityId: old.id,
      before: { stage: old.stage, clientId: old.clientId, buildingId: old.buildingId },
      after: { stage: check.stage, clientId: data.clientId, buildingId: data.buildingId },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: old.id,
      type: "opportunity.qualified",
      data: { clientId: data.clientId, buildingId: data.buildingId },
      at,
    });
  });
}

/** A drag on the board or the "Move to..." menu: between open columns, or within one. */
export async function moveOpportunity(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof moveOpportunitySchema>,
  deps: Deps = {},
): Promise<{ stage: OpportunityStage; position: number }> {
  authorize(ctx, WRITE);
  const data = moveOpportunitySchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    await lockBoard(tx);
    const old = await lockOpportunity(tx, data.id);
    const from = old.stage as OpportunityStage;
    const check = checkMove(
      {
        stage: from,
        hasClient: old.clientId !== null,
        hasSpec: data.stage === "offer" && (await countElevatorSpecs(tx, old.id)) > 0,
      },
      data.from,
      data.stage,
    );
    if (!check.ok) throw new PipelineRefused(check.code);
    const size = (await countColumn(tx, data.stage)) - (from === data.stage ? 1 : 0);
    const position = Math.min(data.position, size);
    if (from === data.stage && position === old.position) return { stage: from, position };
    await closeGap(tx, from, old.position);
    await openGap(tx, data.stage, position);
    await updateOpportunityRow(tx, old.id, { stage: data.stage, position }, by, at);
    await recordAudit(tx, ctx, {
      action: "sales.opportunity.move",
      entityType: "opportunity",
      entityId: old.id,
      before: { stage: from, position: old.position },
      after: { stage: data.stage, position },
    });
    if (from !== data.stage) {
      await recordOpportunityEvent(tx, ctx, {
        opportunityId: old.id,
        type: "opportunity.moved",
        data: { from, to: data.stage },
        at,
      });
    }
    return { stage: data.stage, position };
  });
}

export async function markLost(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof markLostSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = markLostSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    await lockBoard(tx);
    const old = await lockOpportunity(tx, data.id);
    const check = checkLose(old.stage as OpportunityStage);
    if (!check.ok) throw new PipelineRefused(check.code);
    const position = await toColumnEnd(tx, old, "lost");
    await updateOpportunityRow(
      tx,
      old.id,
      { stage: "lost", position, lostReason: data.reason, closedAt: at },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "sales.opportunity.lose",
      entityType: "opportunity",
      entityId: old.id,
      before: { stage: old.stage },
      after: { stage: "lost" },
      reason: data.reason,
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: old.id,
      type: "opportunity.lost",
      data: { from: old.stage, reason: data.reason },
      at,
    });
  });
}

export async function reopenOpportunity(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof reopenOpportunitySchema>,
  deps: Deps = {},
): Promise<{ stage: OpportunityStage }> {
  authorize(ctx, WRITE);
  const data = reopenOpportunitySchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    await lockBoard(tx);
    const old = await lockOpportunity(tx, data.id);
    const to = reopenTo({ stage: old.stage as OpportunityStage, hasClient: old.clientId !== null });
    if (!to.ok) throw new PipelineRefused(to.code);
    const position = await toColumnEnd(tx, old, to.stage);
    await updateOpportunityRow(
      tx,
      old.id,
      { stage: to.stage, position, lostReason: null, closedAt: null },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "sales.opportunity.reopen",
      entityType: "opportunity",
      entityId: old.id,
      before: { stage: "lost", lostReason: old.lostReason },
      after: { stage: to.stage },
      reason: data.reason,
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: old.id,
      type: "opportunity.reopened",
      data: { to: to.stage, reason: data.reason },
      at,
    });
    return { stage: to.stage };
  });
}

/** The sales board: open columns in full, won and lost of the last `closedDays` days. */
export async function getBoard(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof boardSchema> = {},
  deps: Deps = {},
): Promise<Opportunity[]> {
  authorize(ctx, READ);
  const data = boardSchema.parse(input);
  const closedSince = new Date(clock(deps).getTime() - data.closedDays * 86_400_000);
  return selectBoard(db, { ownerId: data.ownerId, q: data.q, closedSince });
}

export async function getOpportunity(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof opportunityIdSchema>,
): Promise<Opportunity> {
  authorize(ctx, READ);
  const { id } = opportunityIdSchema.parse(input);
  const row = await selectOpportunity(db, id);
  if (!row) throw new NotFound();
  return row;
}

export async function listOpportunityHistory(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof opportunityHistorySchema>,
): Promise<OpportunityEvent[]> {
  authorize(ctx, READ);
  const data = opportunityHistorySchema.parse(input);
  return selectOpportunityEvents(db, data.id, { before: data.before, limit: data.limit });
}

/** A client's opportunities, newest first (client page). */
export async function listClientOpportunities(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof clientOpportunitiesSchema>,
): Promise<Opportunity[]> {
  authorize(ctx, READ);
  const { clientId } = clientOpportunitiesSchema.parse(input);
  return selectClientOpportunities(db, clientId);
}
