import { listMyTasks } from "@/modules/projects";
import { matchElevators } from "@/modules/register";
import { listMyElevatorIds } from "@/modules/servicing";
import { can } from "@/platform/actor";

import type { LinkRow } from "../db/links";
import type { TgMessage, TgUser } from "../schemas";
import { queueMessage } from "./outbound";
import { type IntakeStep, type Sender, senderOf } from "./sender";

/**
 * `/mylifts` and `/mytasks` (M5 phase 7, ADR-063, F9): each person sees only
 * what is theirs, read with their own permissions, always in their private
 * chat with the bot (asked in a group, the group only hears "sent privately").
 */
const SHOWN = 10;

export async function answerListCommand(
  step: IntakeStep,
  message: TgMessage,
  from: TgUser,
  link: LinkRow,
  cmd: "mylifts" | "mytasks",
): Promise<"mylifts" | "mytasks" | "ignored"> {
  const sender = await senderOf(step, link, from);
  if (!sender) return "ignored";
  const text = cmd === "mylifts" ? await myLifts(step, sender) : await myTasks(step, sender);
  const cause = [cmd, message.chat.id, message.message_id];
  if (message.chat.type === "private") {
    await queueMessage(step.tx, {
      cause,
      tgChatId: message.chat.id,
      replyTo: message.message_id,
      text,
    });
    return cmd;
  }
  // A list names addresses and assignments: it goes to the sender's private chat, never the group.
  await queueMessage(step.tx, { cause: [...cause, "dm"], tgChatId: from.id, text });
  await queueMessage(step.tx, {
    cause,
    tgChatId: message.chat.id,
    replyTo: message.message_id,
    text: sender.t("sentPrivately"),
  });
  return cmd;
}

async function myLifts(step: IntakeStep, { actor, t }: Sender): Promise<string> {
  if (!can(actor, "servicing.read") || !can(actor, "register.read")) return t("listNoAccess");
  const ids = await listMyElevatorIds(step.tx, actor);
  // With no words, the preferred lifts alone are the answer (active ones only).
  const lifts = ids.length
    ? await matchElevators(step.tx, actor, { q: "", preferIds: ids.slice(0, 500), limit: SHOWN })
    : [];
  if (lifts.length === 0) return t("myLiftsNone");
  const lines = lifts.map((l) => `• ${[l.internalCode, l.label].filter(Boolean).join(" · ")}`);
  // More assigned than shown: the full list is in the CRM (archived ones may be among them).
  return listText(t("myLiftsTitle"), lines, ids.length, t);
}

async function myTasks(step: IntakeStep, { actor, t }: Sender): Promise<string> {
  if (!can(actor, "projects.task.work")) return t("listNoAccess");
  const tasks = await listMyTasks(step.tx, actor, { limit: SHOWN + 1 });
  if (tasks.length === 0) return t("myTasksNone");
  const lines = tasks.slice(0, SHOWN).map(({ task, projectNumber }) => {
    const due = task.dueOn ? ` (${t("due", { date: task.dueOn })})` : "";
    return `• ${projectNumber} · ${task.title}${due}`;
  });
  return listText(t("myTasksTitle"), lines, tasks.length, t);
}

function listText(title: string, lines: string[], total: number, t: Sender["t"]): string {
  const more = total > lines.length ? [t("listMore")] : [];
  return [title, ...lines, ...more].join("\n");
}
