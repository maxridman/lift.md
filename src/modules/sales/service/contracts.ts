import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { createContract } from "@/modules/register";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import {
  type ContractListRow,
  markContractRegistered,
  markMilestonesDue,
  type MilestoneListRow,
  type MilestoneRow,
  selectAllMilestones,
  selectContractForProject,
  selectContractOfProject,
  selectContracts,
  selectContractLinks,
  type MilestoneForBilling,
  selectMilestoneForBilling,
  selectMilestones,
  selectSalesContract,
  selectSigningMilestones,
  setMilestoneStatement,
  setContractProject,
  updateMilestoneTerms,
} from "../db/offers";
import { lockBoard, updateOpportunityRow } from "../db/opportunities";
import {
  insertMilestones,
  insertSalesContract,
  selectLatestOffer,
  selectMilestoneContracts,
} from "../db/offers";
import { checkMilestones } from "../engine/milestones";
import { isOpen, type OpportunityStage } from "../engine/pipeline";
import {
  createManualContractSchema,
  listContractsSchema,
  registerContractSchema,
  salesContractIdSchema,
  updateMilestonesSchema,
} from "../schemas";
import { recordOpportunityEvent } from "./history";
import { assertBuildingOfClient, lockOpportunity, toColumnEnd } from "./opportunities";

/**
 * Sales contracts after approval (M6 phases 6-7, ADR-059): the project made
 * for a contract is linked back here, and other modules can name a contract.
 */
export const LINK_PROJECT_SUBSCRIBER = "sales.link-project";

const READ = "sales.read" as const;
const LINK = "sales.write" as const;

const createdPayload = z
  .object({ projectId: z.uuid(), salesContractId: z.uuid().optional() })
  .loose();

/**
 * `sales.link-project`: a project created for a sales contract is recorded
 * on the contract (once) and in the opportunity's history. Projects made by
 * hand carry no contract and are ignored.
 */
export async function linkContractProject(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; payload: unknown; at?: Date },
): Promise<"linked" | "duplicate" | "not_from_sales" | "no_contract" | "already_linked"> {
  authorize(ctx, LINK);
  const data = createdPayload.parse(job.payload);
  if (!data.salesContractId) return "not_from_sales";
  const contractId = data.salesContractId;
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, LINK_PROJECT_SUBSCRIBER, job.eventId))) return "duplicate";
    const contract = await selectSalesContract(tx, contractId, { lock: true });
    if (!contract) return "no_contract";
    if (!(await setContractProject(tx, contract.id, data.projectId))) return "already_linked";
    await recordAudit(tx, ctx, {
      action: "sales.contract.link_project",
      entityType: "sales_contract",
      entityId: contract.id,
      before: { projectId: null },
      after: { projectId: data.projectId },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: contract.opportunityId,
      type: "contract.project_linked",
      data: { projectId: data.projectId },
      at: job.at ?? new Date(),
    });
    return "linked";
  });
}

export interface SalesContractLink {
  id: string;
  /** Null for a contract made by hand without a lead (ADR-082). */
  opportunityId: string | null;
  /** Null for a contract made by hand. */
  offerNumber: string | null;
}

/** Names sales contracts for other modules' pages (sales.read); unknown ids are left out. */
export async function describeSalesContracts(
  db: DbExecutor,
  ctx: ActorContext,
  ids: readonly string[],
): Promise<SalesContractLink[]> {
  authorize(ctx, READ);
  return selectContractLinks(db, ids);
}

export interface ContractForProject {
  id: string;
  status: string;
  opportunityId: string;
  clientId: string;
  buildingId: string;
  offerNumber: string;
  approvedBy: string;
  title: string;
}

/**
 * A sales contract as the project hand-off reads it (sales.read): site,
 * title, offer number and who approved it, from the records rather than
 * the event. Undefined when unknown or not approved.
 */
export async function getContractForProject(
  db: DbExecutor,
  ctx: ActorContext,
  input: { id: string },
): Promise<ContractForProject | undefined> {
  authorize(ctx, READ);
  const { id } = z.object({ id: z.uuid() }).parse(input);
  const row = await selectContractForProject(db, id);
  // Only an approved offer's contract hands off to projects (not one made by hand).
  if (!row?.approvedBy || !row.offerNumber || !row.opportunityId) return undefined;
  return {
    ...row,
    approvedBy: row.approvedBy,
    offerNumber: row.offerNumber,
    opportunityId: row.opportunityId,
  };
}

// ---- Registration and milestones (M6 phase 7) ----

export const CONTRACT_REGISTERED = "sales.contract.registered.v1";
export const MILESTONES_DUE_SUBSCRIBER = "sales.milestones-due";

const CONTRACT_READ = "sales.contract.read" as const;
const REGISTER = "sales.contract.register" as const;
const REGISTER_WRITE = "register.contract.write" as const;

export interface Deps {
  now?: () => Date;
}

/**
 * Legal registers an approved offer's contract: a register contract of kind
 * installation or supply (never billed monthly: register refuses units on
 * it) is created through register's public API in the same transaction, and
 * the sales contract records it once. A taken number is register's 409.
 */
export async function registerContract(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof registerContractSchema>,
  deps: Deps = {},
): Promise<{ registerContractId: string }> {
  authorize(ctx, REGISTER);
  authorize(ctx, REGISTER_WRITE);
  const data = registerContractSchema.parse(input);
  const by = actingUser(ctx, REGISTER);
  const at = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    const c = await selectSalesContract(tx, data.id, { lock: true });
    if (!c) throw new NotFound();
    if (c.status !== "awaiting_registration") throw new Conflict("contract_not_awaiting");
    const info = (await selectContractForProject(tx, c.id))!;
    // register.createContract opens a savepoint inside this transaction.
    const { id: registerContractId } = await createContract(tx as unknown as Db, ctx, {
      clientId: c.clientId,
      kind: data.kind,
      number: data.number,
      signedOn: data.signedOn,
      validFrom: data.signedOn,
      validUntil: null,
      paymentTermsDays: data.paymentTermsDays,
      idleFeePolicy: "no_adjustment",
    });
    await markContractRegistered(tx, c.id, {
      registerContractId,
      registeredBy: by,
      registeredAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "sales.contract.register",
      entityType: "sales_contract",
      entityId: c.id,
      before: { status: c.status },
      after: { status: "registered", registerContractId, kind: data.kind, number: data.number },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: c.opportunityId,
      type: "contract.registered",
      data: { number: data.number, kind: data.kind },
      at,
    });
    await emit(tx, ctx, {
      type: CONTRACT_REGISTERED,
      aggregateType: "sales_contract",
      aggregateId: c.id,
      payload: {
        contractId: c.id,
        registerContractId,
        opportunityId: c.opportunityId,
        projectId: c.projectId,
        number: data.number,
        offerNumber: info.offerNumber,
        registeredBy: by,
      },
    });
    return { registerContractId };
  });
}

export type SalesContractSummary = ContractListRow;

/** Sales contracts for the contracts page (sales.contract.read), newest first. */
export async function listSalesContracts(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listContractsSchema> = {},
): Promise<SalesContractSummary[]> {
  authorize(ctx, CONTRACT_READ);
  const rows = await selectContracts(db, listContractsSchema.parse(input));
  return rows.map((c) => maskTitle(ctx, c));
}

/**
 * The title of an offer's contract comes from its opportunity, which may
 * name the client: without sales.read it is the offer number instead.
 */
function maskTitle<C extends { origin: string; offerNumber: string | null; title: string }>(
  ctx: ActorContext,
  c: C,
): C {
  return c.origin === "offer" && !can(ctx, READ) ? { ...c, title: c.offerNumber ?? "—" } : c;
}

export type MilestoneSummary = MilestoneListRow & { due: boolean };

/**
 * Payment milestones for accounting (sales.contract.read): a milestone is
 * due once its signing or stage has happened (`dueAt`), or on its date.
 */
export async function listMilestones(
  db: DbExecutor,
  ctx: ActorContext,
  input: { today: string; contractIds?: readonly string[] },
): Promise<MilestoneSummary[]> {
  authorize(ctx, CONTRACT_READ);
  const today = z.iso.date().parse(input.today);
  const contractIds = z.array(z.uuid()).max(500).optional().parse(input.contractIds);
  if (contractIds?.length === 0) return [];
  const rows = await selectAllMilestones(db, { contractIds });
  return rows.map((m) => ({
    ...m,
    due: m.dueAt !== null || (m.dueKind === "date" && m.dueOn !== null && m.dueOn <= today),
  }));
}

const dueEvent = z.discriminatedUnion("type", [
  z.object({
    type: z.literal(CONTRACT_REGISTERED),
    payload: z.object({ contractId: z.uuid() }).loose(),
  }),
  z.object({
    type: z.literal("projects.stage.completed.v1"),
    payload: z.object({ projectId: z.uuid(), stage: z.string().min(1).max(40) }).loose(),
  }),
]);

/**
 * `sales.milestones-due`: registration makes signing milestones due, a
 * completed project stage makes that stage's milestones due (once each);
 * accounting (holders of billing.read who may see contracts) gets a bell.
 */
export async function markMilestonesDueFor(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; type: string; payload: unknown; at: Date },
): Promise<"marked" | "nothing_due" | "duplicate" | "no_contract"> {
  authorize(ctx, CONTRACT_READ);
  authorize(ctx, "billing.read");
  const event = dueEvent.parse({ type: job.type, payload: job.payload });
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, MILESTONES_DUE_SUBSCRIBER, job.eventId))) return "duplicate";
    const contract =
      event.type === CONTRACT_REGISTERED
        ? await selectSalesContract(tx, event.payload.contractId, { lock: true })
        : await selectContractOfProject(tx, event.payload.projectId);
    if (!contract || contract.status === "cancelled") return "no_contract";
    // A stage completed before registration still counts: the work happened.
    const marked = await markMilestonesDue(
      tx,
      contract.id,
      event.type === CONTRACT_REGISTERED
        ? { kind: "signing" }
        : { kind: "stage", stage: event.payload.stage },
      job.at,
    );
    if (!marked.length) return "nothing_due";
    await recordAudit(tx, ctx, {
      action: "sales.milestone.due",
      entityType: "sales_contract",
      entityId: contract.id,
      after: { milestoneIds: marked.map((m) => m.id) },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: contract.opportunityId,
      type: "milestone.due",
      data: { count: marked.length },
      at: job.at,
    });
    const accounting = await listPermissionHolders(tx, ctx, { permission: "billing.read" });
    await notifyUsers(tx, ctx, {
      template: "sales.milestone.due",
      userIds: accounting,
      data: { count: marked.length },
    });
    return "marked";
  });
}

/**
 * A milestone for billing to issue its statement (M8, ADR-061), with the
 * milestone row locked until the caller's transaction ends. Billing calls it
 * inside its issuing transaction, so the milestone can't change meanwhile.
 */
export async function getMilestoneForBilling(
  tx: Tx,
  ctx: ActorContext,
  input: { milestoneId: string },
): Promise<MilestoneForBilling> {
  authorize(ctx, CONTRACT_READ);
  const id = z.uuid().parse(input.milestoneId);
  const m = await selectMilestoneForBilling(tx, id);
  if (!m) throw new NotFound();
  return m;
}

/**
 * Records that billing issued the milestone's statement (once; same
 * transaction as the statement, whose `milestone_id` points back: the
 * database checks both links agree at commit).
 */
export async function linkMilestoneStatement(
  tx: Tx,
  ctx: ActorContext,
  input: { milestoneId: string; statementId: string; number: string },
  deps: { now?: () => Date } = {},
): Promise<void> {
  authorize(ctx, CONTRACT_READ);
  const data = z
    .object({ milestoneId: z.uuid(), statementId: z.uuid(), number: z.string().min(1).max(40) })
    .parse(input);
  const by = actingUser(ctx, CONTRACT_READ);
  const at = (deps.now ?? (() => new Date()))();
  const m = await selectMilestoneForBilling(tx, data.milestoneId);
  if (!m) throw new NotFound();
  if (m.statementId !== null) throw new Conflict("milestone_already_billed");
  if (!(await setMilestoneStatement(tx, { ...m, statementId: data.statementId, by, at }))) {
    throw new Conflict("stale_milestone");
  }
  await recordAudit(tx, ctx, {
    action: "sales.milestone.billed",
    entityType: "contract_milestone",
    entityId: m.id,
    before: { statementId: null },
    after: { statementId: data.statementId, number: data.number },
  });
  await recordOpportunityEvent(tx, ctx, {
    opportunityId: m.opportunityId,
    type: "milestone.billed",
    data: { label: m.label, number: data.number },
    at,
  });
}

// ---- Changing milestones (M8 phase 2, ADR-061) ----

const MILESTONE_WRITE = "sales.milestone.write" as const;

/**
 * Management changes payment milestones with a reason before they are due
 * or invoiced: label, amount and a dated milestone's (future) date. The due
 * kind and stage stay as offered. The amounts still add up to the contract
 * total (checked here for a clear error, and by the database at commit).
 * A due or invoiced milestone is fixed (milestone_fixed).
 */
export async function updateMilestones(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateMilestonesSchema>,
  deps: Deps = {},
): Promise<{ changed: number }> {
  authorize(ctx, MILESTONE_WRITE);
  authorize(ctx, CONTRACT_READ);
  const data = updateMilestonesSchema.parse(input);
  const by = actingUser(ctx, MILESTONE_WRITE);
  const at = (deps.now ?? (() => new Date()))();
  const today = todayInChisinau(at);
  return db.transaction(async (tx) => {
    // Contract, then its milestones (billing's issue locks only the one milestone row).
    const c = await selectSalesContract(tx, data.contractId, { lock: true });
    if (!c) throw new NotFound();
    if (c.status === "cancelled") throw new Conflict("contract_cancelled");
    const current = await selectMilestones(tx, c.id, { lock: true });
    const byId = new Map(current.map((m) => [m.id, m]));
    const changes = [];
    for (const [i, edit] of data.milestones.entries()) {
      const m = byId.get(edit.id);
      if (!m) throw new NotFound();
      if (m.version !== edit.version) throw new Conflict("stale_milestone");
      const due =
        m.dueAt !== null || (m.dueKind === "date" && m.dueOn !== null && m.dueOn <= today);
      const dueOn = m.dueKind === "date" ? (edit.dueOn ?? m.dueOn) : null;
      const same = m.label === edit.label && m.amountBani === edit.amountBani && m.dueOn === dueOn;
      if (same) continue;
      if (m.statementId !== null || due) throw new Conflict("milestone_fixed");
      if (m.dueKind !== "date" && edit.dueOn) {
        throw new Conflict("milestone_not_dated", [
          { path: `milestones.${i}.dueOn`, code: "milestone_not_dated" },
        ]);
      }
      if (dueOn !== null && dueOn <= today) {
        throw new Conflict("milestone_date_past", [
          { path: `milestones.${i}.dueOn`, code: "milestone_date_past" },
        ]);
      }
      changes.push({ before: m, label: edit.label, amountBani: edit.amountBani, dueOn });
    }
    if (!changes.length) return { changed: 0 };
    const after = new Map(changes.map((ch) => [ch.before.id, ch.amountBani]));
    const total = current.reduce((sum, m) => sum + (after.get(m.id) ?? m.amountBani), 0n);
    if (total !== c.totalGrossBani) throw new Conflict("milestones_total");
    for (const ch of changes) {
      const ok = await updateMilestoneTerms(tx, {
        id: ch.before.id,
        version: ch.before.version,
        label: ch.label,
        amountBani: ch.amountBani,
        dueOn: ch.dueOn,
        by,
        at,
      });
      if (!ok) throw new Conflict("stale_milestone");
    }
    await recordAudit(tx, ctx, {
      action: "sales.milestone.update",
      entityType: "sales_contract",
      entityId: c.id,
      before: {
        milestones: changes.map(({ before: m }) => ({
          id: m.id,
          label: m.label,
          amountBani: String(m.amountBani),
          dueOn: m.dueOn,
        })),
      },
      after: {
        milestones: changes.map((ch) => ({
          id: ch.before.id,
          label: ch.label,
          amountBani: String(ch.amountBani),
          dueOn: ch.dueOn,
        })),
      },
      reason: data.reason,
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: c.opportunityId,
      type: "milestone.changed",
      data: { count: changes.length, reason: data.reason },
      at,
    });
    return { changed: changes.length };
  });
}

/**
 * The milestones due on signing (the prepayment) of a sales contract, for
 * projects' prepayment gate through src/composition (ADR-080). Not a service:
 * no actor; the project service that asks has authorized its own caller.
 */
export async function signingMilestones(
  db: DbExecutor,
  salesContractId: string,
): Promise<{ amountBani: bigint; statementId: string | null }[]> {
  return selectSigningMilestones(db, z.uuid().parse(salesContractId));
}

// ---- Contracts made by hand and the contract page (CRM revision 2 PR E, ADR-082) ----

/**
 * Legal records a contract agreed outside an offer: client and building,
 * subject, kind, number, signing date, total and payment milestones (they
 * must add up to the total). It is registered at once (a register contract
 * of kind installation or supply in the same transaction), so its signing
 * milestones fall due as for an offer's. Given an open opportunity (needs
 * sales.write too), the contract wins it, and a prospect becomes the client.
 */
export async function createManualContract(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createManualContractSchema>,
  deps: Deps = {},
): Promise<{ id: string; registerContractId: string }> {
  authorize(ctx, REGISTER);
  authorize(ctx, REGISTER_WRITE);
  const data = createManualContractSchema.parse(input);
  if (data.opportunityId) authorize(ctx, LINK);
  const by = actingUser(ctx, REGISTER);
  const at = (deps.now ?? (() => new Date()))();
  const plan = data.milestones.map((m) => ({
    label: m.label,
    amountBani: m.amountBani,
    dueKind: m.dueKind,
    dueStage: m.dueStage ?? null,
    dueOn: m.dueOn ?? null,
  }));
  const check = checkMilestones(plan, data.totalGrossBani);
  if (!check.ok) {
    throw new Conflict(check.code, [
      {
        path: check.index === undefined ? "milestones" : `milestones.${check.index}`,
        code: check.code,
      },
    ]);
  }
  // No project is made for a contract made by hand, so a stage never completes.
  const staged = plan.findIndex((m) => m.dueKind === "stage");
  if (staged >= 0) {
    throw new Conflict("stage_needs_project", [
      { path: `milestones.${staged}.dueKind`, code: "stage_needs_project" },
    ]);
  }
  await assertBuildingOfClient(db, ctx, data.clientId, data.buildingId);
  const id = newId(at);
  return db.transaction(async (tx) => {
    const opportunityId = data.opportunityId
      ? await winOpportunity(tx, ctx, data.opportunityId, data, by, at)
      : null;
    await insertSalesContract(tx, {
      id,
      offerId: null,
      opportunityId,
      origin: "manual",
      title: data.title,
      clientId: data.clientId,
      buildingId: data.buildingId,
      totalGrossBani: data.totalGrossBani,
      createdBy: by,
      createdAt: at,
    });
    await insertMilestones(
      tx,
      plan.map((m, position) => ({
        id: newId(at),
        contractId: id,
        position,
        ...m,
        createdBy: by,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      })),
    );
    // register.createContract opens a savepoint inside this transaction.
    const { id: registerContractId } = await createContract(tx as unknown as Db, ctx, {
      clientId: data.clientId,
      kind: data.kind,
      number: data.number,
      signedOn: data.signedOn,
      validFrom: data.signedOn,
      validUntil: null,
      paymentTermsDays: data.paymentTermsDays,
      idleFeePolicy: "no_adjustment",
    });
    await markContractRegistered(tx, id, {
      registerContractId,
      registeredBy: by,
      registeredAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "sales.contract.create",
      entityType: "sales_contract",
      entityId: id,
      before: null,
      after: {
        origin: "manual",
        opportunityId,
        clientId: data.clientId,
        buildingId: data.buildingId,
        kind: data.kind,
        number: data.number,
        registerContractId,
        totalGrossBani: data.totalGrossBani.toString(),
        milestones: plan.map((m) => ({ ...m, amountBani: m.amountBani.toString() })),
      },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId,
      type: "contract.registered",
      data: { number: data.number, kind: data.kind },
      at,
    });
    await emit(tx, ctx, {
      type: CONTRACT_REGISTERED,
      aggregateType: "sales_contract",
      aggregateId: id,
      payload: {
        contractId: id,
        registerContractId,
        opportunityId,
        projectId: null,
        number: data.number,
        offerNumber: null,
        registeredBy: by,
      },
    });
    return { id, registerContractId };
  });
}

/** The opportunity a contract made by hand wins: open, no live offer, on the same site. */
async function winOpportunity(
  tx: Tx,
  ctx: ActorContext,
  opportunityId: string,
  site: { clientId: string; buildingId: string },
  by: string,
  at: Date,
): Promise<string> {
  await lockBoard(tx);
  const o = await lockOpportunity(tx, opportunityId);
  if (!isOpen(o.stage as OpportunityStage)) throw new Conflict("opportunity_closed");
  if (o.clientId && (o.clientId !== site.clientId || o.buildingId !== site.buildingId)) {
    throw new Conflict("site_mismatch", [{ path: "site", code: "site_mismatch" }]);
  }
  const latest = await selectLatestOffer(tx, o.id);
  if (latest && (latest.status === "draft" || latest.status === "submitted")) {
    throw new Conflict("offer_live");
  }
  const position = await toColumnEnd(tx, o, "won");
  await updateOpportunityRow(
    tx,
    o.id,
    { stage: "won", position, closedAt: at, clientId: site.clientId, buildingId: site.buildingId },
    by,
    at,
  );
  await recordAudit(tx, ctx, {
    action: "sales.opportunity.won",
    entityType: "opportunity",
    entityId: o.id,
    before: { stage: o.stage, clientId: o.clientId, buildingId: o.buildingId },
    after: { stage: "won", clientId: site.clientId, buildingId: site.buildingId },
    reason: "contract made by hand",
  });
  await recordOpportunityEvent(tx, ctx, {
    opportunityId: o.id,
    type: "opportunity.moved",
    data: { from: o.stage, to: "won" },
    at,
  });
  return o.id;
}

export interface SalesContractDetail {
  contract: ContractListRow;
  milestones: (MilestoneRow & { due: boolean })[];
}

/**
 * One sales contract with its milestones, for the contract page
 * (sales.contract.read). The title of an offer's contract comes from its
 * opportunity, which may name the client: without sales.read it is the
 * offer number instead.
 */
export async function getSalesContract(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof salesContractIdSchema>,
  deps: Deps = {},
): Promise<SalesContractDetail> {
  authorize(ctx, CONTRACT_READ);
  const { id } = salesContractIdSchema.parse(input);
  const [contract] = await selectContracts(db, { id });
  if (!contract) throw new NotFound();
  const today = todayInChisinau((deps.now ?? (() => new Date()))());
  const milestones = (await selectMilestones(db, contract.id)).map((m) => ({
    ...m,
    due: m.dueAt !== null || (m.dueKind === "date" && m.dueOn !== null && m.dueOn <= today),
  }));
  return { contract: maskTitle(ctx, contract), milestones };
}

/** Names milestones and their contracts for billing's statement page (sales.contract.read). */
export async function describeMilestones(
  db: DbExecutor,
  ctx: ActorContext,
  input: { ids: readonly string[] },
): Promise<{ id: string; contractId: string; label: string }[]> {
  authorize(ctx, CONTRACT_READ);
  const ids = z.array(z.uuid()).max(200).parse(input.ids);
  return selectMilestoneContracts(db, ids);
}
