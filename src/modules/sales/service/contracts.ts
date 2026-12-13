import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { markProcessed } from "@/platform/outbox";

import {
  selectContractForProject,
  selectContractLinks,
  selectSalesContract,
  setContractProject,
} from "../db/offers";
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
