import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { createContract } from "@/modules/register";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit, markProcessed } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import {
  type ContractListRow,
  markContractRegistered,
  markMilestonesDue,
  type MilestoneListRow,
  selectAllMilestones,
  selectContractForProject,
  selectContractOfProject,
  selectContracts,
  selectContractLinks,
  selectSalesContract,
  setContractProject,
} from "../db/offers";
import { listContractsSchema, registerContractSchema } from "../schemas";
import { recordOpportunityEvent } from "./history";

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
  opportunityId: string;
  offerNumber: string;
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
  if (!row?.approvedBy) return undefined;
  return { ...row, approvedBy: row.approvedBy };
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
  return selectContracts(db, listContractsSchema.parse(input));
}

export type MilestoneSummary = MilestoneListRow & { due: boolean };

/**
 * Payment milestones for accounting (sales.contract.read): a milestone is
 * due once its signing or stage has happened (`dueAt`), or on its date.
 */
export async function listMilestones(
  db: DbExecutor,
  ctx: ActorContext,
  input: { today: string },
): Promise<MilestoneSummary[]> {
  authorize(ctx, CONTRACT_READ);
  const today = z.iso.date().parse(input.today);
  const rows = await selectAllMilestones(db);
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
