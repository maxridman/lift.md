import { recordAudit } from "@/modules/audit";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { NotFound } from "@/platform/problem";

import { lockChatRow, selectGroups, updateChat } from "../db/chats";
import { selectMessageIdByTg } from "../db/messages";
import { botText } from "../engine/texts";
import { chatDecisionSchema, chatIdSchema } from "../schemas";
import { queueMessage } from "./outbound";

/**
 * Telegram Groups (ADR-063): the bot keeps nothing from a group until an
 * admin approves it with a context, maintenance (lifts) or installation
 * (projects). Blocking stops it again; the bot stays in the group silent.
 */
const MANAGE = "telegram.chats.manage" as const;

export type GroupContext = "maintenance" | "installation";

export interface TelegramGroup {
  id: string;
  title: string | null;
  kind: string;
  status: "pending" | "approved" | "blocked";
  context: GroupContext | null;
  botMember: "member" | "admin" | "left";
  createdAt: string;
  decidedAt: string | null;
}

export async function listTelegramGroups(db: Db, ctx: ActorContext): Promise<TelegramGroup[]> {
  authorize(ctx, MANAGE);
  const rows = await selectGroups(db);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    kind: r.kind,
    status: r.status as TelegramGroup["status"],
    context: r.context as GroupContext | null,
    botMember: r.botMember as TelegramGroup["botMember"],
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
  }));
}

/** Approves a group (or changes its context); the group is told once per decision. */
export async function approveTelegramGroup(
  db: Db,
  ctx: ActorContext,
  input: unknown,
  deps: { now?: () => Date } = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const { chatId, context } = chatDecisionSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const now = (deps.now ?? (() => new Date()))();
  await db.transaction(async (tx) => {
    const row = await lockChatRow(tx, chatId);
    if (!row || row.kind === "private") throw new NotFound();
    if (row.status === "approved" && row.context === context) return;
    await updateChat(tx, chatId, { status: "approved", context, decidedBy: by, decidedAt: now });
    await recordAudit(tx, ctx, {
      action: "telegram.chat.approve",
      entityType: "telegram_chat",
      entityId: chatId,
      before: { status: row.status, context: row.context },
      after: { status: "approved", context },
    });
    const t = botText("ro");
    await queueMessage(tx, {
      cause: ["group.approved", chatId, now.toISOString()],
      tgChatId: row.tgChatId,
      text: t("groupApproved", {
        context: t(context === "maintenance" ? "contextMaintenance" : "contextInstallation"),
      }),
    });
  });
}

export async function blockTelegramGroup(
  db: Db,
  ctx: ActorContext,
  input: unknown,
  deps: { now?: () => Date } = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const { chatId } = chatIdSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const now = (deps.now ?? (() => new Date()))();
  await db.transaction(async (tx) => {
    const row = await lockChatRow(tx, chatId);
    if (!row || row.kind === "private") throw new NotFound();
    if (row.status === "blocked") return;
    await updateChat(tx, chatId, { status: "blocked", decidedBy: by, decidedAt: now });
    await recordAudit(tx, ctx, {
      action: "telegram.chat.block",
      entityType: "telegram_chat",
      entityId: chatId,
      before: { status: row.status, context: row.context },
      after: { status: "blocked" },
    });
  });
}

/**
 * A stored report's id by its Telegram chat and message ids, or null (not
 * kept: unapproved group, unlinked sender). For tools such as the demo seed.
 */
export async function findReportId(
  db: Db,
  ctx: ActorContext,
  input: { tgChatId: number; tgMessageId: number },
): Promise<string | null> {
  authorize(ctx, MANAGE);
  return (await selectMessageIdByTg(db, input.tgChatId, input.tgMessageId)) ?? null;
}
