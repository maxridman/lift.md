import type { z } from "zod";

import { queueClientMessage } from "@/modules/notifications";
import { getClientReach } from "@/modules/register";
import { type ActorContext, authorize } from "@/platform/actor";
import { formatDate, todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { formatMoney } from "@/platform/money";
import { DomainError } from "@/platform/problem";

import { selectCompanyProfile } from "../db/approval";
import { selectReceivables } from "../db/payments";
import { sendDebtorRemindersSchema } from "../schemas";

/**
 * Debtor reminders (CRM revision 2 PR H2, ADR-086): one client or many at
 * once, by SMS, email or both, from a template. Each client gets its own
 * text: what it owes (overdue, else outstanding) and the oldest overdue due
 * date. A client that owes nothing or can't be reached is skipped with a
 * reason; the others are sent. Every message is logged on the client.
 */
const READ = "billing.read" as const;
const SEND = "notifications.client.send" as const;

type Deps = { now?: () => Date };

export interface ReminderOutcome {
  sent: number;
  skipped: { clientId: string; reason: string }[];
}

export async function sendDebtorReminders(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof sendDebtorRemindersSchema>,
  deps: Deps = {},
): Promise<ReminderOutcome> {
  authorize(ctx, READ);
  authorize(ctx, SEND);
  const data = sendDebtorRemindersSchema.parse(input);
  const today = todayInChisinau((deps.now ?? (() => new Date()))());
  const ids = [...new Set(data.clientIds)];
  const wanted = new Set(ids);
  const owed = new Map(
    (await selectReceivables(db, today))
      .filter((r) => wanted.has(r.clientId))
      .map((r) => [r.clientId, r]),
  );
  const reach = new Map(
    (await getClientReach(db, ctx, { clientIds: ids })).map((r) => [r.clientId, r]),
  );
  const company = (await selectCompanyProfile(db))?.legalName ?? "";
  return db.transaction(async (tx) => {
    const outcome: ReminderOutcome = { sent: 0, skipped: [] };
    for (const clientId of ids) {
      const debt = owed.get(clientId);
      const to = reach.get(clientId);
      if (!debt || debt.outstandingBani <= 0n) {
        outcome.skipped.push({ clientId, reason: "nothing_owed" });
        continue;
      }
      if (!to) {
        outcome.skipped.push({ clientId, reason: "not_found" });
        continue;
      }
      try {
        await queueClientMessage(
          tx,
          ctx,
          {
            purpose: "debtor_reminder",
            templateId: data.templateId,
            channel: data.channel,
            to,
            values: {
              client: to.name,
              amount: formatMoney(debt.overdueBani > 0n ? debt.overdueBani : debt.outstandingBani),
              dueDate: debt.oldestOverdue ? formatDate(debt.oldestOverdue) : "",
              company,
            },
            related: { type: "register.client", id: clientId },
          },
          deps,
        );
        outcome.sent += 1;
      } catch (error) {
        // Its checks run before anything is written, so the others still go.
        if (!(error instanceof DomainError) || error.status !== 409) throw error;
        outcome.skipped.push({ clientId, reason: error.code });
      }
    }
    return outcome;
  });
}
