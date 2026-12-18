import { listMyTasks } from "@/modules/projects";
import { listMyDay } from "@/modules/roster";
import { matchElevators } from "@/modules/register";
import { listTasks } from "@/modules/tasks";
import { getOpenIdlePeriod, listMyElevatorIds } from "@/modules/servicing";
import { can, systemActor } from "@/platform/actor";

import { ACTION_PERMISSION } from "../engine/actions";
import { addDays, todayInChisinau } from "@/platform/dates";

import { type ChatRow, selectChatById } from "../db/chats";
import type { LinkRow } from "../db/links";
import { lockConversation, selectReportedElevatorIds } from "../db/messages";
import { lockMessage } from "../db/suggestions";
import {
  lockOpenVisit,
  lockVisit,
  selectLatestInVisit,
  selectRecentVisitsOf,
  selectVisit,
  selectVisitSuggestions,
  type VisitRow,
} from "../db/visits";
import type { InlineKeyboard } from "../ports";
import type { TgMessage, TgUpdate, TgUser } from "../schemas";
import { queueMessage } from "./outbound";
import { type IntakeStep, type Sender, senderOf } from "./sender";
import { showLiftCard } from "./lift-card";
import { canReopen, refreshCard, reopenVisit } from "./visits";

/**
 * `/mylifts` and `/mytasks` (M5 phase 7, ADR-063, F9): each person sees only
 * what is theirs, read with their own permissions, always in their private
 * chat with the bot (asked in a group, the group only hears "sent privately").
 */
const SHOWN = 10;

export type ListCommand = "mylifts" | "mytasks" | "myday" | "problems";

export async function answerListCommand(
  step: IntakeStep,
  message: TgMessage,
  from: TgUser,
  link: LinkRow,
  cmd: ListCommand,
): Promise<ListCommand | "ignored"> {
  const sender = await senderOf(step, link, from);
  if (!sender) return "ignored";
  const { text, keyboard } =
    cmd === "mylifts"
      ? { text: await myLifts(step, sender), keyboard: undefined }
      : cmd === "mytasks"
        ? { text: await myTasks(step, sender), keyboard: undefined }
        : cmd === "myday"
          ? { text: await myDay(step, sender), keyboard: undefined }
          : await myProblems(step, sender, from.id);
  const cause = [cmd, message.chat.id, message.message_id];
  if (message.chat.type === "private") {
    await queueMessage(step.tx, {
      cause,
      tgChatId: message.chat.id,
      replyTo: message.message_id,
      text,
      ...(keyboard ? { keyboard } : {}),
    });
    return cmd;
  }
  // A list names addresses and assignments: it goes to the sender's private chat, never the group.
  await queueMessage(step.tx, {
    cause: [...cause, "dm"],
    tgChatId: from.id,
    text,
    ...(keyboard ? { keyboard } : {}),
  });
  await queueMessage(step.tx, {
    cause,
    tgChatId: message.chat.id,
    replyTo: message.message_id,
    text: sender.t("sentPrivately"),
  });
  return cmd;
}

/** `/mylifts` also lists the lifts reported on lately (bot v2, Max 2026-12-17: 30 days). */
export const MY_LIFTS_REPORTED_DAYS = 30;

async function myLifts(step: IntakeStep, { actor, link, t }: Sender): Promise<string> {
  if (!can(actor, "servicing.read") || !can(actor, "register.read")) return t("listNoAccess");
  const assigned = await listMyElevatorIds(step.tx, actor);
  const since = new Date(step.now.getTime() - MY_LIFTS_REPORTED_DAYS * 86_400_000);
  const reported = await selectReportedElevatorIds(step.tx, link.userId, since, 500);
  const ids = [...new Set([...assigned, ...reported])];
  // With no words, the preferred lifts alone are the answer (active ones only).
  const lifts = ids.length
    ? await matchElevators(step.tx, actor, { q: "", preferIds: ids.slice(0, 500), limit: SHOWN })
    : [];
  if (lifts.length === 0) return t("myLiftsNone");
  const lines = lifts.map((l) => `• ${[l.internalCode, l.label].filter(Boolean).join(" · ")}`);
  // More lifts than shown: the full list is in the CRM (archived ones may be among them).
  return listText(t("myLiftsTitle"), lines, ids.length, t);
}

async function myTasks(step: IntakeStep, { actor, t }: Sender): Promise<string> {
  const general = can(actor, "tasks.work");
  const project = can(actor, "projects.task.work");
  if (!general && !project) return t("listNoAccess");
  // General tasks (given by @mention or in the CRM) first, then project tasks.
  const lines: string[] = [];
  let total = 0;
  if (general) {
    const tasks = await listTasks(step.tx, actor, {
      side: "mine",
      status: "open",
      limit: SHOWN + 1,
    });
    total += tasks.length;
    for (const task of tasks) {
      const due = task.dueOn ? ` (${t("due", { date: task.dueOn })})` : "";
      // 🛠: taken on (bot v2, ADR-093).
      lines.push(`${task.startedAt ? "🛠" : "•"} ${task.title}${due}`);
    }
  }
  if (project) {
    const tasks = await listMyTasks(step.tx, actor, { limit: SHOWN + 1 });
    total += tasks.length;
    for (const { task, projectNumber } of tasks.slice(0, SHOWN)) {
      const due = task.dueOn ? ` (${t("due", { date: task.dueOn })})` : "";
      lines.push(`• ${projectNumber} · ${task.title}${due}`);
    }
  }
  if (total === 0) return t("myTasksNone");
  return listText(t("myTasksTitle"), lines.slice(0, SHOWN), total, t);
}

/**
 * `/myday` (CRM revision 2 T3, ADR-089): today's roster for the sender, the
 * planned visits and crew days, each Visited or not yet.
 */
async function myDay(step: IntakeStep, { actor, t }: Sender): Promise<string> {
  if (!can(actor, "roster.maintenance.member") && !can(actor, "roster.installation.member")) {
    return t("listNoAccess");
  }
  const entries = await listMyDay(step.tx, actor, { now: () => step.now });
  if (entries.length === 0) return t("myDayNone");
  const lines = entries.slice(0, SHOWN).map((e) => {
    const mark = e.status === "visited" ? "✅" : e.status === "missed" ? "⚠️" : "•";
    return `${mark} ${[e.target.label, e.target.detail].filter(Boolean).join(" · ")}`;
  });
  return listText(t("myDayTitle"), lines, entries.length, t);
}

function listText(title: string, lines: string[], total: number, t: Sender["t"]): string {
  const more = total > lines.length ? [t("listMore")] : [];
  return [title, ...lines, ...more].join("\n");
}

/** How far back /problems looks, and how many visits it reads at most. */
const PROBLEM_DAYS = 14;
const PROBLEM_VISITS = 200;

/** A /problems button's callback data ("pr:<visit id>", 39 bytes). */
export function encodeProblem(visitId: string): string {
  return `pr:${visitId}`;
}

export function isProblemData(data: string | undefined): boolean {
  return (data ?? "").startsWith("pr:");
}

function decodeProblem(data: string | undefined): string | null {
  const match = /^pr:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(
    data ?? "",
  );
  return match ? match[1]! : null;
}

/** Reads lift labels and open stops for the person's own visits only. */
function problemReader(requestId: string) {
  return systemActor("worker:telegram.problems", ["register.read", "servicing.read"], {
    requestId,
  });
}

/**
 * `/problems` (Max 2026-12-14: "Нужно составить список всех лифтов которые
 * имеют проблему чтобы в боте можно было к ним вернуться и поправить"): the
 * lifts the sender reported on in the last 14 days that are still stopped or
 * still have items waiting for the office, each with a button that brings
 * its card back.
 */
async function myProblems(
  step: IntakeStep,
  { actor, t }: Sender,
  tgUserId: number,
): Promise<{ text: string; keyboard: InlineKeyboard | undefined }> {
  if (!can(actor, "servicing.read") || !can(actor, "register.read")) {
    return { text: t("listNoAccess"), keyboard: undefined };
  }
  const reader = problemReader(step.requestId);
  const since = addDays(todayInChisinau(step.now), -PROBLEM_DAYS);
  const latest = new Map<string, VisitRow>();
  for (const v of await selectRecentVisitsOf(step.tx, tgUserId, since, PROBLEM_VISITS)) {
    if (!latest.has(v.elevatorId)) latest.set(v.elevatorId, v);
  }
  const found: { visit: VisitRow; stopFrom: string | null; pending: number }[] = [];
  const chats = new Map<string, boolean>();
  for (const visit of latest.values()) {
    if (found.length > SHOWN) break;
    if (!chats.has(visit.chatId)) {
      chats.set(visit.chatId, (await selectChatById(step.tx, visit.chatId))?.status === "approved");
    }
    // A chat the bot no longer works in has no card to come back to.
    if (!chats.get(visit.chatId)) continue;
    const stop = await getOpenIdlePeriod(step.tx, reader, { elevatorId: visit.elevatorId });
    const pending = (await selectVisitSuggestions(step.tx, visit.id)).filter(
      (s) => s.status === "pending",
    ).length;
    if (stop || pending > 0) found.push({ visit, stopFrom: stop?.from ?? null, pending });
  }
  if (found.length === 0) return { text: t("problemsNone"), keyboard: undefined };
  const shown = found.slice(0, SHOWN);
  const labels = await liftLabels(
    step,
    shown.map((f) => f.visit.elevatorId),
  );
  const lines = shown.map(({ visit, stopFrom, pending }) => {
    const state = [
      ...(stopFrom ? [`⛔ ${t("cardStopped", { from: shortDay(stopFrom) })}`] : []),
      ...(pending > 0 ? [`📨 ${t("problemsPending", { n: pending })}`] : []),
    ].join(" · ");
    return `• ${labels.get(visit.elevatorId)?.full ?? "—"} — ${state}`;
  });
  const keyboard = shown.map(({ visit }) => [
    { text: `🛗 ${labels.get(visit.elevatorId)?.short ?? "—"}`, data: encodeProblem(visit.id) },
  ]);
  return { text: listText(t("problemsTitle"), lines, found.length, t), keyboard };
}

async function liftLabels(step: IntakeStep, ids: readonly string[]) {
  const lifts = await matchElevators(step.tx, problemReader(step.requestId), {
    q: "",
    preferIds: [...ids],
    limit: ids.length,
  });
  return new Map(
    lifts.map((l) => [
      l.id,
      {
        full: [l.internalCode, l.label].filter(Boolean).join(" · "),
        short: (l.internalCode ?? l.label).slice(0, 40),
      },
    ]),
  );
}

/** "14.12" from an ISO day. */
function shortDay(day: string): string {
  const [, month, date] = day.split("-");
  return `${date}.${month}`;
}

/**
 * A /problems button: today's visit opens again (if it was closed), its
 * group card is redrawn, and the lift card opens in this chat with its
 * buttons (`showLiftCard`); an older visit's card is shown without buttons,
 * with how to open today's card (send the lift's code).
 */
export async function answerProblemPress(
  step: IntakeStep,
  chat: ChatRow,
  callback: NonNullable<TgUpdate["callback_query"]>,
  link: LinkRow,
): Promise<"action" | "button_refused" | "ignored"> {
  const { tx } = step;
  const sender = await senderOf(step, link, callback.from);
  if (!sender) return "ignored";
  const reply = (text: string, toast = false) =>
    queueMessage(tx, {
      cause: ["cb", callback.id],
      tgChatId: chat.tgChatId,
      text,
      callbackId: callback.id,
      ...(toast ? { toast: true } : {}),
    });
  const visitId = decodeProblem(callback.data);
  const seen = visitId ? await selectVisit(tx, visitId) : undefined;
  const own = seen ? await selectLatestInVisit(tx, seen.id, callback.from.id) : undefined;
  const visitChat = seen ? await selectChatById(tx, seen.chatId) : undefined;
  // The lift card names everything the visit holds: it opens only in the presser's private chat.
  if (chat.kind !== "private" || !seen || !own || !visitChat || visitChat.status !== "approved") {
    await reply(sender.t("notYours"), true);
    return "button_refused";
  }
  if (!can(sender.actor, "servicing.read") || !can(sender.actor, "register.read")) {
    await reply(sender.t("listNoAccess"), true);
    return "button_refused";
  }
  const label = (await liftLabels(step, [seen.elevatorId])).get(seen.elevatorId);
  const lift = label?.full ?? "—";
  if (seen.day !== todayInChisinau(step.now)) {
    // An older day's card is shown as it is (what still waits for the office), without buttons.
    await showLiftCard(step, sender, callback.from.id, chat, seen.id, {
      cause: ["cb", callback.id],
      callbackId: callback.id,
      note: sender.t("problemsOlder", { lift, day: shortDay(seen.day), code: label?.short ?? "" }),
    });
    return "action";
  }
  // Same lock order as the card's buttons: conversation, report, then the visit.
  await lockConversation(tx, visitChat.id, callback.from.id);
  await lockMessage(tx, own.id);
  const visit = await lockVisit(tx, seen.id);
  if (!visit) {
    await reply(sender.t("notYours"), true);
    return "button_refused";
  }
  let shown: VisitRow | undefined = visit;
  if (visit.closedAt) {
    // Opening the visit again is a change: it needs the card buttons' own permission.
    if (!can(sender.actor, ACTION_PERMISSION.elevator)) {
      await reply(sender.t("notYours"), true);
      return "button_refused";
    }
    const reopened = canReopen(visit, step.now)
      ? await reopenVisit(step, sender.actor, visit, visitChat)
      : false;
    if (!reopened) shown = await lockOpenVisit(tx, visitChat.id, visit.elevatorId);
    if (!shown) {
      await reply(sender.t("visitCannotReopen"));
      return "button_refused";
    }
    if (!reopened) await refreshCard(tx, shown.id, visitChat);
  } else {
    await refreshCard(tx, visit.id, visitChat);
  }
  // Max 2026-12-14: the card itself opens here, to keep working with it.
  await showLiftCard(step, sender, callback.from.id, chat, shown.id, {
    cause: ["cb", callback.id],
    callbackId: callback.id,
  });
  return "action";
}
