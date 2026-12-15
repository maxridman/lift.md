import { z } from "zod";

import {
  listMessagesAbout,
  queueClientMessage,
  recordNoticePostponed,
} from "@/modules/notifications";
import { getClientReach } from "@/modules/register";
import { createTask } from "@/modules/tasks";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { addDays, formatDate, todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { formatMoney } from "@/platform/money";
import { Conflict, NotFound } from "@/platform/problem";

import { selectAllMilestones, selectMilestoneWithContract } from "../db/offers";
import { postponePaymentNoticeSchema, sendPaymentNoticeSchema } from "../schemas";

/**
 * Payment notices (CRM revision 2 PR H2, ADR-086). Once a milestone falls
 * due (signing, its project stage, or its date), the contract page asks
 * whoever may message clients: "Send the client a payment notice now?"
 * Now sends it from a template (SMS, email or both); Not now gives them a
 * task to send it tomorrow. Either answer ends the question; the log keeps
 * both, and a notice can be sent again later.
 */
const CONTRACT_READ = "sales.contract.read" as const;
const SEND = "notifications.client.send" as const;
const RELATED = "sales.milestone";

type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export interface PaymentNotice {
  milestoneId: string;
  label: string;
  amountBani: bigint;
  /** What was done about it, newest: nothing yet, sent, or put off with a task. */
  state: "ask" | "sent" | "postponed";
  at: Date | null;
}

const isDue = (
  m: { dueAt: Date | null; dueKind: string; dueOn: string | null },
  today: string,
): boolean => m.dueAt !== null || (m.dueKind === "date" && m.dueOn !== null && m.dueOn <= today);

/** A contract's due milestones and their notice state; empty for those who may not send. */
export async function listPaymentNotices(
  db: DbExecutor,
  ctx: ActorContext,
  input: { contractId: string },
  deps: Deps = {},
): Promise<PaymentNotice[]> {
  authorize(ctx, CONTRACT_READ);
  if (!can(ctx, SEND)) return [];
  const contractId = z.uuid().parse(input.contractId);
  const today = todayInChisinau(clock(deps));
  const due = (await selectAllMilestones(db, { contractIds: [contractId] })).filter((m) =>
    isDue(m, today),
  );
  const messages = await listMessagesAbout(db, ctx, {
    relatedType: RELATED,
    relatedIds: due.map((m) => m.id),
  });
  return due.map((m) => {
    const last = messages.find((x) => x.relatedId === m.id);
    return {
      milestoneId: m.id,
      label: m.label,
      amountBani: m.amountBani,
      state: last ? last.status : "ask",
      at: last?.createdAt ?? null,
    };
  });
}

async function dueMilestone(db: DbExecutor, milestoneId: string, today: string) {
  const m = await selectMilestoneWithContract(db, z.uuid().parse(milestoneId));
  if (!m) throw new NotFound();
  if (m.contractStatus === "cancelled") throw new Conflict("contract_cancelled");
  if (!isDue(m, today)) throw new Conflict("milestone_not_due");
  return m;
}

export async function sendPaymentNotice(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof sendPaymentNoticeSchema>,
  deps: Deps = {},
): Promise<{ id: string; deliveries: number }> {
  authorize(ctx, CONTRACT_READ);
  authorize(ctx, SEND);
  const data = sendPaymentNoticeSchema.parse(input);
  const today = todayInChisinau(clock(deps));
  const m = await dueMilestone(db, data.milestoneId, today);
  const [to] = await getClientReach(db, ctx, { clientIds: [m.clientId] });
  if (!to) throw new NotFound();
  return db.transaction((tx) =>
    queueClientMessage(
      tx,
      ctx,
      {
        purpose: "payment_notice",
        templateId: data.templateId,
        channel: data.channel,
        to,
        values: {
          client: to.name,
          amount: formatMoney(m.amountBani),
          dueDate: formatDate(m.dueOn ?? today),
          reference: m.label,
          project: m.title ?? m.offerNumber ?? "",
        },
        related: { type: RELATED, id: m.id },
      },
      deps,
    ),
  );
}

/** "Not now": a task for the person to send it tomorrow, and the question closes. */
export async function postponePaymentNotice(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof postponePaymentNoticeSchema>,
  deps: Deps = {},
): Promise<{ taskId: string }> {
  authorize(ctx, CONTRACT_READ);
  authorize(ctx, SEND);
  const me = actingUser(ctx, SEND);
  const today = todayInChisinau(clock(deps));
  const { milestoneId } = postponePaymentNoticeSchema.parse(input);
  const m = await dueMilestone(db, milestoneId, today);
  const reference = m.title ?? m.offerNumber ?? "";
  return db.transaction(async (tx) => {
    const { id: taskId } = await createTask(
      tx,
      ctx,
      {
        title: `Payment notice: ${m.label}${reference ? ` (${reference})` : ""}`.slice(0, 200),
        description: `/sales/contracts/${m.contractId}`,
        assigneeId: me,
        dueOn: addDays(today, 1),
      },
      deps,
    );
    await recordNoticePostponed(
      tx,
      ctx,
      {
        clientId: m.clientId,
        purpose: "payment_notice",
        related: { type: RELATED, id: m.id },
        taskId,
      },
      deps,
    );
    return { taskId };
  });
}
