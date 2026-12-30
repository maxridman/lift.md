import { randomBytes } from "node:crypto";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { Forbidden, NotFound, RateLimited } from "@/platform/problem";

import { selectGroupsSeen } from "../db/chats";
import {
  countCodesSince,
  endLink,
  type LinkRow,
  replaceCode,
  selectLiveLinkByUser,
  selectLiveLinks,
} from "../db/links";
import { hashCode } from "../engine/ids";
import { linkLocale, botText } from "../engine/texts";
import { userIdSchema } from "../schemas";
import { queueMessage } from "./outbound";

/**
 * Account links (ADR-063, docs/SECURITY.md section 5): a staff user makes a
 * one-time code on their profile (10 minutes, single use, only its SHA-256
 * kept) and sends `/start <code>` to the bot, usually by the deep link.
 * One Telegram account per user and one user per account; unlinking takes
 * effect at once (the next message is treated as a stranger's).
 */
const SELF = "identity.self.manage" as const;
const CODE_MINUTES = 10;
/** At most this many codes per user in CODE_MINUTES. */
const MAX_CODES = 5;

export interface LinkCode {
  code: string;
  expiresAt: string;
  /** `https://t.me/<bot>?start=<code>`, when the bot's username is configured. */
  deepLink: string | null;
}

export async function createLinkCode(
  db: Db,
  ctx: ActorContext,
  deps: { now?: () => Date; botUsername?: string } = {},
): Promise<LinkCode> {
  authorize(ctx, SELF);
  if (ctx.kind !== "user") throw new Forbidden(SELF);
  const now = (deps.now ?? (() => new Date()))();
  const code = randomBytes(12).toString("base64url");
  const expiresAt = new Date(now.getTime() + CODE_MINUTES * 60_000);
  await db.transaction(async (tx) => {
    const since = new Date(now.getTime() - CODE_MINUTES * 60_000);
    if ((await countCodesSince(tx, ctx.userId, since)) >= MAX_CODES) {
      throw new RateLimited(CODE_MINUTES * 60);
    }
    await replaceCode(tx, { codeHash: hashCode(code), userId: ctx.userId, expiresAt }, now);
    await recordAudit(tx, ctx, {
      action: "telegram.link.code",
      entityType: "user",
      entityId: ctx.userId,
      after: { expiresAt: expiresAt.toISOString() },
    });
  });
  const bot =
    deps.botUsername && /^[A-Za-z0-9_]{5,32}$/.test(deps.botUsername) ? deps.botUsername : null;
  return {
    code,
    expiresAt: expiresAt.toISOString(),
    deepLink: bot ? `https://t.me/${bot}?start=${code}` : null,
  };
}

export interface MyTelegramLink {
  tgName: string | null;
  tgUsername: string | null;
  linkedAt: string;
}

export async function getMyTelegramLink(db: Db, ctx: ActorContext): Promise<MyTelegramLink | null> {
  authorize(ctx, SELF);
  if (ctx.kind !== "user") return null;
  const link = await selectLiveLinkByUser(db, ctx.userId);
  return link
    ? { tgName: link.tgName, tgUsername: link.tgUsername, linkedAt: link.linkedAt.toISOString() }
    : null;
}

async function unlink(
  db: Db,
  ctx: ActorContext,
  userId: string,
  by: string,
  now: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const link = await selectLiveLinkByUser(tx, userId);
    if (!link) return false;
    await endLink(tx, link.id, by, now);
    await recordAudit(tx, ctx, {
      action: "telegram.link.remove",
      entityType: "telegram_user_link",
      entityId: link.id,
      before: { userId, tgUserId: link.tgUserId },
      after: { unlinkedBy: by },
    });
    // The private chat's id is the account's id.
    await queueMessage(tx, {
      cause: ["unlinked", link.id],
      tgChatId: link.tgUserId,
      text: botText(linkLocale(link))("unlinked"),
    });
    return true;
  });
}

export async function unlinkMyTelegram(
  db: Db,
  ctx: ActorContext,
  deps: { now?: () => Date } = {},
): Promise<boolean> {
  authorize(ctx, SELF);
  if (ctx.kind !== "user") throw new Forbidden(SELF);
  return unlink(db, ctx, ctx.userId, ctx.userId, (deps.now ?? (() => new Date()))());
}

/** An admin unlinks someone else's account (a lost phone, a person who left). */
export async function unlinkTelegramUser(
  db: Db,
  ctx: ActorContext,
  input: unknown,
  deps: { now?: () => Date } = {},
): Promise<void> {
  authorize(ctx, "telegram.chats.manage");
  const { userId } = userIdSchema.parse(input);
  const by = actingUser(ctx, "telegram.chats.manage");
  if (!(await unlink(db, ctx, userId, by, (deps.now ?? (() => new Date()))()))) {
    throw new NotFound();
  }
}

export interface LinkedTelegram extends MyTelegramLink {
  userId: string;
}

/** Every live link, of deactivated users too: the user list and page say who has linked Telegram. */
export async function listLinkedTelegram(db: Db, ctx: ActorContext): Promise<LinkedTelegram[]> {
  authorize(ctx, "telegram.users.read");
  return (await selectLiveLinks(db)).map((l) => ({
    userId: l.userId,
    tgName: l.tgName,
    tgUsername: l.tgUsername,
    linkedAt: l.linkedAt.toISOString(),
  }));
}

export type Team = "maintenance" | "installation";

export interface TelegramUser {
  userId: string;
  name: string;
  roleCode: string;
  tgName: string | null;
  tgUsername: string | null;
  linkedAt: string;
  lastSeenAt: string | null;
  groups: string[];
  /** By role (servicing, technician: maintenance; projects, installation: installation) and the groups seen in. */
  teams: Team[];
}

const ROLE_TEAM: Record<string, Team> = {
  servicing: "maintenance",
  technician: "maintenance",
  projects: "installation",
  installation: "installation",
};

/** Telegram Users (F12): every linked, active staff user, with the teams they belong to. */
export async function listTelegramUsers(
  db: Db,
  ctx: ActorContext,
  deps: { now?: () => Date } = {},
): Promise<TelegramUser[]> {
  authorize(ctx, "telegram.users.read");
  const [links, staff] = await Promise.all([
    selectLiveLinks(db),
    listStaff(db, ctx, { permission: SELF }, deps),
  ]);
  const byId = new Map(staff.map((s) => [s.id, s]));
  const live = links.filter((l): l is LinkRow => byId.has(l.userId));
  const seen = await selectGroupsSeen(
    db,
    live.map((l) => l.tgUserId),
  );
  return live.map((l) => {
    const person = byId.get(l.userId)!;
    const groups = seen.filter((g) => g.tgUserId === l.tgUserId);
    const teams = new Set<Team>();
    const roleTeam = ROLE_TEAM[person.roleCode];
    if (roleTeam) teams.add(roleTeam);
    for (const g of groups)
      if (g.context === "maintenance" || g.context === "installation") teams.add(g.context);
    return {
      userId: l.userId,
      name: person.name,
      roleCode: person.roleCode,
      tgName: l.tgName,
      tgUsername: l.tgUsername,
      linkedAt: l.linkedAt.toISOString(),
      lastSeenAt: l.lastSeenAt?.toISOString() ?? null,
      groups: groups.map((g) => g.title ?? "").filter(Boolean),
      teams: [...teams].sort(),
    };
  });
}
