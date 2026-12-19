import { z } from "zod";

import type { Db } from "@/platform/db/transaction";
import { markProcessed } from "@/platform/outbox";

import { botText } from "../engine/texts";
import { taskKeyboard } from "./mentions";
import { deliverNotice, telegramRecipient } from "./notices";

/**
 * Tasks in Telegram (CRM revision 2 T3, ADR-089): a task given to someone, a
 * planned roster visit or crew day (a roster task), and a task reminder
 * reach the person in their private chat with a Done button. Someone not
 * linked to Telegram keeps the CRM bell only. Since ADR-097 the person's
 * Tasks switch, quiet hours and burst limit apply.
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
  deps: { now?: () => Date } = {},
): Promise<
  "sent" | "held" | "folded" | "unlinked" | "no_access" | "switched_off" | "duplicate" | "invalid"
> {
  const parsed = noticeSchema.safeParse(input.payload);
  if (!parsed.success) return "invalid";
  const notice = parsed.data;
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, TASK_NOTICE_SUBSCRIBER, input.eventId))) return "duplicate";
    // Rights and settings as they are now (ADR-097): someone unlinked, deactivated, no longer
    // on tasks, or who switched Tasks off in Telegram hears nothing (the title can name a
    // client or an address); quiet hours and the burst limit are the person's own.
    const recipient = await telegramRecipient(tx, {
      userId: notice.userId,
      category: "tasks",
      permission: "tasks.work",
      job: TASK_NOTICE_SUBSCRIBER,
      requestId: input.eventId,
      now,
    });
    if (typeof recipient === "string") return recipient;
    const t = botText(recipient.locale);
    const due = notice.dueOn ? t("taskDue", { day: shortDay(notice.dueOn) }) : "";
    const outcome = await deliverNotice(tx, {
      cause: ["task", input.eventId],
      userId: notice.userId,
      recipient,
      text: t(notice.kind === "assigned" ? "taskGiven" : "taskReminder", {
        title: notice.title,
        due,
      }),
      // The same buttons as an @mention task's (mentions.ts taskPress).
      keyboard: taskKeyboard(t, notice.taskId),
      permission: "tasks.work",
      category: "tasks",
      now,
    });
    return outcome;
  });
}

/** "16.12" from "2026-12-16". */
function shortDay(day: string): string {
  return `${day.slice(8, 10)}.${day.slice(5, 7)}`;
}
