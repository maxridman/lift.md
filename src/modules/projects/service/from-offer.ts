import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { markProcessed } from "@/platform/outbox";

import { selectProject, selectProjectOfSalesContract } from "../db/projects";
import { insertNewProject } from "./projects";
import { insertNewTask } from "./tasks";

export const FROM_OFFER_SUBSCRIBER = "projects.from-offer";

const READ = "projects.read" as const;
const MANAGE = "projects.manage" as const;
/** Telling Legal lists who works on tasks, so the approver needs it too. */
const WORK = "projects.task.work" as const;
/** Creating the task itself. */
const WRITE = "projects.task.write" as const;
/** Legal registers the contract (ADR-059); the task goes to that department. */
const LEGAL = "legal";

/** Read from the sales records by the job (not taken from the event payload). */
const contractSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  opportunityId: z.uuid(),
  clientId: z.uuid(),
  buildingId: z.uuid(),
  offerNumber: z.string().regex(/^OF-[0-9]{4,}$/),
  title: z.string().trim().min(1).max(200),
  approvedBy: z.uuid(),
});
export type OfferContract = z.infer<typeof contractSchema>;

export interface Deps {
  now?: () => Date;
}

/**
 * Worker side of an approved offer (`projects.from-offer`, M6 phase 6): a
 * project for the sales contract plus a "Register Contract" task for Legal,
 * made on the approver's behalf with their permissions as they are now.
 * Once per event and once per contract. Without `projects.manage`,
 * `projects.task.write` and `projects.task.work` (or when
 * the approver is gone) nothing is made: the worker audits why and the
 * approver, if still here, gets a bell.
 */
export async function createProjectFromOffer(
  db: Db,
  worker: ActorContext,
  approver: ActorContext | null,
  job: { eventId: string; contract: OfferContract },
  deps: Deps = {},
): Promise<"created" | "duplicate" | "already_created" | "not_allowed" | "cancelled"> {
  authorize(worker, READ);
  const c = contractSchema.parse(job.contract);
  const data = {
    contractId: c.id,
    opportunityId: c.opportunityId,
    clientId: c.clientId,
    buildingId: c.buildingId,
    number: c.offerNumber,
    title: c.title,
    approvedBy: c.approvedBy,
  };
  const at = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, FROM_OFFER_SUBSCRIBER, job.eventId))) return "duplicate";
    if (c.status === "cancelled") return "cancelled";
    if (!approver || ![MANAGE, WRITE, WORK].every((p) => can(approver, p))) {
      await recordAudit(tx, worker, {
        action: "projects.project.skip",
        entityType: "sales_contract",
        entityId: data.contractId,
        after: { reason: "approver_not_allowed", approvedBy: data.approvedBy },
      });
      // The bell needs sales.read to open the offer; the approver had it to approve.
      if (approver && can(approver, "sales.read")) {
        await notifyUsers(tx, approver, {
          template: "sales.offer.no_project",
          userIds: [data.approvedBy],
          data: { opportunityId: data.opportunityId, number: data.number },
        });
      }
      return "not_allowed";
    }
    if (await selectProjectOfSalesContract(tx, data.contractId)) return "already_created";
    const by = actingUser(approver, MANAGE);
    const { id } = await insertNewProject(
      tx,
      approver,
      by,
      {
        title: data.title,
        clientId: data.clientId,
        buildingId: data.buildingId,
        salesContractId: data.contractId,
      },
      at,
    );
    const p = (await selectProject(tx, id))!;
    // Stored text, in the default document language (ro), like other generated titles.
    await insertNewTask(
      tx,
      db,
      approver,
      by,
      p,
      {
        stage: "configuration",
        title: `Înregistrați contractul (${data.number})`,
        departmentRole: LEGAL,
      },
      at,
    );
    return "created";
  });
}
