import { z } from "zod";

import { actorOnBehalfOf } from "@/modules/identity";
import { can } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { markProcessed } from "@/platform/outbox";

import { selectLiveLinkByUser } from "../db/links";
import { botText, linkLocale } from "../engine/texts";
import { queueMessage } from "./outbound";
import { encodeTask } from "./mentions";

/**
 * Tasks in Telegram (CRM revision 2 T3, ADR-089): a task given to someone, a
 * planned roster visit or crew day (a roster task), and a task reminder
 * reach the person in their private chat with a Done button. Someone not
 * linked to Telegram keeps the CRM bell only.
 */
export const TASK_NOTICE_SUBSCRIBER = "telegram.task-notice";

const noticeSchema = z.object({
  taskId: z.uuid(),
  userId: z.uuid(),
  // Shown as given (tasks caps titles); a longer one is cut, never dropped.
  title: z
    .string()
    .min(1)
    .transform((s) => s.slice(0, 300)),
  dueOn: z.iso.date().nullable(),
  kind: z.enum(["assigned", "reminder"]),
});

export async function sendTaskNotice(
  db: Db,
  input: { eventId: string; payload: unknown },
): Promise<"sent" | "unlinked" | "no_access" | "duplicate" | "invalid"> {
  const parsed = noticeSchema.safeParse(input.payload);
  if (!parsed.success) return "invalid";
  const notice = parsed.data;
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, TASK_NOTICE_SUBSCRIBER, input.eventId))) return "duplicate";
    const link = await selectLiveLinkByUser(tx, notice.userId);
    if (!link) return "unlinked";
    // Rights as they are now: someone deactivated or no longer on tasks since the event
    // hears nothing (the title can name a client or an address).
    const actor = await actorOnBehalfOf(tx, {
      userId: notice.userId,
      job: "telegram.task-notice",
      requestId: input.eventId,
      now: new Date(),
    });
    if (!actor || !can(actor, "tasks.work")) return "no_access";
    const t = botText(linkLocale(link));
    const due = notice.dueOn ? t("taskDue", { day: shortDay(notice.dueOn) }) : "";
    await queueMessage(tx, {
      cause: ["task", input.eventId],
      tgChatId: link.tgUserId,
      text: t(notice.kind === "assigned" ? "taskGiven" : "taskReminder", {
        title: notice.title,
        due,
      }),
      // The same Done as an @mention task's (mentions.ts taskDonePress).
      keyboard: [[{ text: t("taskDoneButton"), data: encodeTask(notice.taskId) }]],
    });
    return "sent" as const;
  });
}

/** "16.12" from "2026-12-16". */
function shortDay(day: string): string {
  return `${day.slice(8, 10)}.${day.slice(5, 7)}`;
}
