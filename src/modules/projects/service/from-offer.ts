import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { markProcessed } from "@/platform/outbox";

import { selectProject, selectProjectOfSalesContract } from "../db/projects";
import { selectBoard, updateTaskRow } from "../db/tasks";
import { recordProjectEvent } from "./history";
import { insertNewProject } from "./projects";
import { insertNewTask } from "./tasks";

export const FROM_OFFER_SUBSCRIBER = "projects.from-offer";
export const CONTRACT_REGISTERED_SUBSCRIBER = "projects.contract-registered";

/** The Legal task's title, stored in the default document language (ro). */
export const registerTaskTitle = (offerNumber: string) =>
  `Înregistrați contractul (${offerNumber})`;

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
        title: registerTaskTitle(data.number),
        departmentRole: LEGAL,
      },
      at,
    );
    return "created";
  });
}

const registeredPayload = z
  .object({
    projectId: z.uuid().nullish(),
    number: z.string().trim().min(1).max(60),
    // Null for a sales contract made by hand, which has no project (ADR-082).
    offerNumber: z
      .string()
      .regex(/^OF-[0-9]{4,}$/)
      .nullish(),
    registeredBy: z.uuid(),
  })
  .loose();

/**
 * `projects.contract-registered`: the registration shows in the project's
 * history and the "Register Contract" task made for it is marked done
 * (by whoever registered). Once per event.
 */
export async function recordContractRegistered(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; payload: unknown; at: Date },
): Promise<"recorded" | "duplicate" | "no_project"> {
  authorize(ctx, READ);
  const data = registeredPayload.parse(job.payload);
  const projectId = data.projectId;
  const offerNumber = data.offerNumber;
  if (!projectId || !offerNumber) return "no_project";
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, CONTRACT_REGISTERED_SUBSCRIBER, job.eventId))) {
      return "duplicate";
    }
    const p = await selectProject(tx, projectId, { lock: true });
    if (!p) return "no_project";
    await recordProjectEvent(tx, ctx, {
      projectId: p.id,
      type: "contract.registered",
      data: { number: data.number },
      at: job.at,
    });
    const title = registerTaskTitle(offerNumber);
    const open = (await selectBoard(tx, p.id)).filter(
      (t) => t.status === "open" && t.departmentRole === LEGAL && t.title === title,
    );
    for (const t of open) {
      await updateTaskRow(
        tx,
        t.id,
        { status: "done", doneBy: data.registeredBy, doneAt: job.at },
        data.registeredBy,
        job.at,
      );
      await recordAudit(tx, ctx, {
        action: "projects.task.status",
        entityType: "project_task",
        entityId: t.id,
        before: { status: "open" },
        after: { status: "done", reason: "contract_registered", registeredBy: data.registeredBy },
      });
      await recordProjectEvent(tx, ctx, {
        projectId: p.id,
        taskId: t.id,
        type: "task.status_changed",
        data: { from: "open", to: "done" },
        at: job.at,
      });
    }
    return "recorded";
  });
}
