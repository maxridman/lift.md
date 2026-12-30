/**
 * Demo Telegram reports (M5 phase 10; Max chose "Build it" on 2026-12-13):
 * two made-up staff accounts linked to made-up Telegram accounts, two
 * approved demo groups (Maintenance and Installation), and reports in every
 * review state, so Maintenance Queries, Installation Queries, Telegram Users
 * and the lift history have something to show. Every update goes through
 * the bot's own services (webhook inbox, intake, sorting without a model,
 * review), as Telegram would send it; nothing is written by hand. Names,
 * accounts and chats are made up and start with "Demo". The bot's replies
 * the seed needs go to a fake gateway, never to Telegram. Runs once: when a
 * demo group exists it changes nothing.
 */
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { createFakeTelegram } from "../../src/integrations/telegram/fake";
import { type Auth, createUser, listUsers } from "../../src/modules/identity";
import { listElevators, setElevatorLinkUps } from "../../src/modules/register";
import { assignElevators } from "../../src/modules/servicing";
import {
  approveTelegramGroup,
  causeId,
  confirmSuggestion,
  createLinkCode,
  findReportId,
  listQueries,
  listTelegramGroups,
  processUpdate,
  receiveUpdate,
  rejectSuggestion,
  type ReviewDeps,
  sendOutbound,
  structureMessage,
} from "../../src/modules/telegram";
import type { ActorContext, UserActor } from "../../src/platform/actor";
import type { SecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";

export const DEMO_GROUP_PREFIX = "Demo:";

type TgUser = { id: number; is_bot: false; first_name: string; language_code: string };
type TgChat = { id: number; type: "supergroup"; title: string };

/** Made-up Telegram ids, far from real ones. */
const TECH: TgUser = {
  id: 91_000_000_001,
  is_bot: false,
  first_name: "Demo Ion",
  language_code: "ro",
};
const FITTER: TgUser = {
  id: 91_000_000_002,
  is_bot: false,
  first_name: "Demo Petru",
  language_code: "ro",
};
const MAINTENANCE: TgChat = {
  id: -1_009_100_000_001,
  type: "supergroup",
  title: "Demo: Mentenanță",
};
const INSTALLATION: TgChat = { id: -1_009_100_000_002, type: "supergroup", title: "Demo: Montaj" };

export interface DemoTelegramDeps {
  auth: Auth;
  box: SecretBox;
  appUrl: string;
  servicing: ReviewDeps["servicing"];
}

export interface DemoTelegramResult {
  skipped: boolean;
  reports: number;
  confirmed: number;
  rejected: number;
}

export async function seedDemoTelegram(
  db: NodePgDatabase,
  actor: ActorContext,
  deps: DemoTelegramDeps,
  now: Date = new Date(),
): Promise<DemoTelegramResult> {
  const groups = await listTelegramGroups(db, actor);
  if (groups.some((g) => g.title?.startsWith(DEMO_GROUP_PREFIX))) {
    return { skipped: true, reports: 0, confirmed: 0, rejected: 0 };
  }
  const { items } = await listElevators(db, actor, { limit: 20, status: "active" });
  if (items.length < 3) throw new Error("load the demo register first");
  const [e1, e2, e3] = items;

  const gateway = createFakeTelegram();
  // Update ids only have to be unique; real ones are far smaller.
  let updateId = 9_000_000_000_000 + Math.floor(now.getTime() / 1000);
  const lastMessage = new Map<number, number>();
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  /** One update, received and processed as the worker would. */
  async function deliver(update: Record<string, unknown>, at: Date) {
    const id = ++updateId;
    if (!(await receiveUpdate(db, { update_id: id, ...update }))) {
      throw new Error(`update ${id} was refused`);
    }
    const done = await processUpdate(db, { now: () => at }, { updateId: id, eventId: newId() });
    return done.outcome;
  }
  async function send(from: TgUser, chat: TgChat, text: string, at: Date) {
    const id = (lastMessage.get(chat.id) ?? 0) + 1;
    lastMessage.set(chat.id, id);
    const date = Math.floor(at.getTime() / 1000);
    await deliver({ message: { message_id: id, date, chat, from, text } }, at);
    return { chatId: chat.id, id };
  }
  /** Sends the bot's "which lift?" through the fake and presses its first option. */
  async function pickFirst(from: TgUser, report: { chatId: number; id: number }, at: Date) {
    const outboundId = causeId("ask", report.chatId, report.id);
    const { outcome } = await sendOutbound(db, { gateway, now: () => at }, { outboundId });
    const prompt = gateway.sent.find((m) => m.chatId === report.chatId && m.replyTo === report.id);
    if (outcome !== "sent" || !prompt) return false;
    const callback_query = {
      id: `demo-${newId()}`,
      from,
      data: "t:0",
      message: { message_id: prompt.messageId, chat: { id: report.chatId, type: "supergroup" } },
    };
    return (await deliver({ callback_query }, at)) === "button";
  }

  // Two made-up staff, each linked to a made-up Telegram account.
  const staff = [
    {
      tg: TECH,
      name: "Demo Ion Tehnician",
      email: "demo.tehnician@example.com",
      role: "technician",
    },
    {
      tg: FITTER,
      name: "Demo Petru Montator",
      email: "demo.montator@example.com",
      role: "installation",
    },
  ] as const;
  const known = await listUsers(db, actor);
  const userIds: string[] = [];
  for (const person of staff) {
    const existing = known.find((u) => u.email.toLowerCase() === person.email);
    const userId =
      existing?.id ??
      (
        await createUser(
          db,
          deps.auth,
          actor,
          { name: person.name, email: person.email, role: person.role, locale: "ro" },
          { box: deps.box, appUrl: deps.appUrl },
        )
      ).userId;
    userIds.push(userId);
    const self: UserActor = {
      kind: "user",
      userId,
      role: person.role,
      permissions: new Set(["identity.self.manage"]),
      requestId: newId(),
    };
    const { code } = await createLinkCode(db, self, { now: () => ago(300) });
    const date = Math.floor(ago(300).getTime() / 1000);
    const chat = { id: person.tg.id, type: "private" };
    const text = `/start ${code}`;
    await deliver({ message: { message_id: 1, date, chat, from: person.tg, text } }, ago(300));
  }
  await assignElevators(
    db,
    actor,
    { userId: userIds[0], elevatorIds: [e1!.id, e2!.id] },
    { now: () => ago(300) },
  );
  // Both have a UPS (ADR-118): one due for its half-yearly discharge, one marked lately.
  for (const [lift, dispatcherLinkType, days] of [
    [e1!, "gsm", 200],
    [e2!, "phone_cable", 30],
  ] as const) {
    await setElevatorLinkUps(
      db,
      actor,
      { elevatorId: lift.id, dispatcherLink: "yes", dispatcherLinkType, ups: "yes" },
      { now: () => ago(days * 24 * 60) },
    );
  }

  // The bot is added to both groups; an admin approves each with its context.
  for (const [chat, context] of [
    [MAINTENANCE, "maintenance"],
    [INSTALLATION, "installation"],
  ] as const) {
    const joined = { chat, from: TECH, new_chat_member: { status: "member" } };
    await deliver({ my_chat_member: joined }, ago(290));
    const group = (await listTelegramGroups(db, actor)).find((g) => g.title === chat.title);
    if (!group) throw new Error(`demo group "${chat.title}" was not recorded`);
    await approveTelegramGroup(db, actor, { chatId: group.id, context });
  }

  // Maintenance: three reports name their lift; a fourth names none and joins the open visit.
  const stopped = await send(
    TECH,
    MAINTENANCE,
    `${e1!.internalCode} liftul stă din 10:30, ușa cabinei nu se închide`,
    ago(240),
  );
  const fixed = await send(
    TECH,
    MAINTENANCE,
    `${e2!.internalCode} am schimbat contactorul, liftul funcționează`,
    ago(200),
  );
  const asked = await send(
    TECH,
    MAINTENANCE,
    `${e3!.internalCode} trebuie un buton nou la etajul 4`,
    ago(160),
  );
  const reports = [stopped, fixed, asked];
  // A follow-up naming no lift joins the technician's open visit (bot v2, ADR-091).
  const noisy = await send(
    TECH,
    MAINTENANCE,
    "Butonul de la etajul 4 se blochează uneori, revin mâine cu piesa",
    ago(120),
  );
  reports.push(noisy);
  // Installation: a site report put on the first open project.
  const site = await send(
    FITTER,
    INSTALLATION,
    "Ghidajele de la etajul 3 sunt montate, lipsesc 40 buloane M10",
    ago(90),
  );
  if (await pickFirst(FITTER, site, ago(89))) reports.push(site);

  // Sorted without a model: each report becomes one item for the office.
  const ids = new Map<{ chatId: number; id: number }, string>();
  for (const report of reports) {
    const messageId = await findReportId(db, actor, {
      tgChatId: report.chatId,
      tgMessageId: report.id,
    });
    if (!messageId) continue;
    ids.set(report, messageId);
    await structureMessage(db, { now: () => ago(60) }, { messageId, eventId: newId() });
  }

  // The office confirmed one (a note in the lift's history) and rejected one.
  const pending = (await listQueries(db, actor, { section: "maintenance" })).reports;
  const itemOf = (report: { chatId: number; id: number }) =>
    pending.find((r) => {
      const id = ids.get(report);
      // A visit's card holds all its messages; the report may not be its first.
      return r.messageId === id || r.entries.some((e) => e.messageId === id);
    })?.suggestions[0];
  let confirmed = 0;
  let rejected = 0;
  const done = itemOf(fixed);
  if (done) {
    await confirmSuggestion(
      db,
      actor,
      { id: done.id, version: done.version },
      { servicing: deps.servicing, now: () => ago(30) },
    );
    confirmed += 1;
  }
  const duplicate = itemOf(asked);
  if (duplicate) {
    await rejectSuggestion(
      db,
      actor,
      { id: duplicate.id, version: duplicate.version, reason: "Demo: already ordered yesterday" },
      { now: () => ago(25) },
    );
    rejected += 1;
  }
  return { skipped: false, reports: ids.size, confirmed, rejected };
}
