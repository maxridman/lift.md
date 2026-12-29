import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, can } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import * as links from "../db/links";
import type { Space } from "../engine/access";
import {
  ENDED_SHOWN_MS,
  LINK_DAYS_MAX,
  linkExpiry,
  type LinkState,
  linkState,
  PASSWORD_MAX,
  PASSWORD_MIN,
  RECORD_KEPT_MS,
  TRY_KEPT_MS,
} from "../engine/link";
import { hashLinkPassword, linkTokenHash, newLinkToken } from "./link-secret";
import { authorOf, shareableTarget } from "./link-target";
import { authorizeFiles, userOf } from "./place";

/**
 * External links, for the people who make them (ADR-111, step 4). What a
 * visitor does with one is in public-link.ts. The address and the password
 * never reach an audit row, a log or a stored answer.
 */
export const LINK = "files_link";
const MY_LINKS_LIMIT = 100;
const LINKS_AT_ONCE = 5;

export const createLinkSchema = z.object({
  kind: z.enum(["file", "folder"]),
  /** The entry, or the folder. */
  id: z.uuid(),
  recipient: z.string().trim().min(1).max(200),
  password: z.string().trim().min(PASSWORD_MIN).max(PASSWORD_MAX),
  days: z.number().int().min(1).max(LINK_DAYS_MAX),
});

/** Makes a link. Its address is in this answer only: later nobody can read it again. */
export async function createLink(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createLinkSchema>,
  now: Date = new Date(),
): Promise<{ id: string; token: string; expiresAt: Date }> {
  authorize(ctx, "files.link.create");
  const userId = userOf(ctx);
  const data = createLinkSchema.parse(input);
  const pointer = {
    entryId: data.kind === "file" ? data.id : null,
    folderId: data.kind === "folder" ? data.id : null,
  };
  const target = await shareableTarget(db, ctx, userId, pointer);
  if (!target) throw new NotFound();
  if (target.kind === "file" && !target.file) throw new Conflict("file_not_ready");
  const token = newLinkToken();
  const id = newId();
  const expiresAt = linkExpiry(now, data.days);
  const passwordHash = await hashLinkPassword(data.password);
  await db.transaction(async (tx) => {
    await links.insertLink(tx, {
      id,
      tokenHash: linkTokenHash(token),
      passwordHash,
      ...pointer,
      recipient: data.recipient,
      createdBy: userId,
      createdAt: now,
      expiresAt,
    });
    await recordAudit(tx, ctx, {
      action: "files.link.create",
      entityType: LINK,
      entityId: id,
      before: null,
      after: { ...pointer, expiresAt: expiresAt.toISOString() },
    });
  });
  return { id, token, expiresAt };
}

export interface LinkItem {
  id: string;
  kind: "file" | "folder";
  /** Null once the link can't open: the target is gone, or its author may not share it now. */
  name: string | null;
  mimeType: string | null;
  space: Space | null;
  recipient: string;
  createdBy: string;
  createdAt: Date;
  expiresAt: Date;
  /** `stopped`: still open, but its target or its author's right is gone. */
  state: LinkState | "stopped";
  downloads: number;
  lastDownload: Date | null;
}

/**
 * The person's own links, and for a files.manage holder every link to
 * something in Shared Files: open ones, and those that ended this month.
 */
export async function listLinks(
  db: Db,
  ctx: ActorContext,
  now: Date = new Date(),
): Promise<{ items: LinkItem[]; more: boolean }> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const rows = await links.selectLinks(db, {
    userId,
    shared: can(ctx, "files.manage"),
    endedSince: new Date(now.getTime() - ENDED_SHOWN_MS),
    now,
    limit: MY_LINKS_LIMIT + 1,
  });
  const page = rows.slice(0, MY_LINKS_LIMIT);
  const downloads = await links.selectDownloads(
    db,
    page.map((r) => r.id),
  );
  const authors = new Map<string, ReturnType<typeof authorOf>>();
  const describeLink = async (row: links.LinkRow): Promise<LinkItem> => {
    if (!authors.has(row.createdBy)) authors.set(row.createdBy, authorOf(db, row, now));
    const author = await authors.get(row.createdBy)!;
    const target = author && (await shareableTarget(db, author, row.createdBy, row));
    const state = linkState(row, now);
    const seen = downloads.get(row.id);
    const file = target?.kind === "file" ? target.file : null;
    return {
      id: row.id,
      kind: row.entryId ? "file" : "folder",
      name: target?.kind === "folder" ? target.name : (file?.name ?? null),
      mimeType: file?.mimeType ?? null,
      space: target?.space ?? null,
      recipient: row.recipient,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      state: state === "active" && !target ? "stopped" : state,
      downloads: seen?.count ?? 0,
      lastDownload: seen?.last ?? null,
    };
  };
  // A few at a time: each one asks the database several things.
  const items: LinkItem[] = [];
  for (let i = 0; i < page.length; i += LINKS_AT_ONCE) {
    items.push(...(await Promise.all(page.slice(i, i + LINKS_AT_ONCE).map(describeLink))));
  }
  return { items, more: rows.length > MY_LINKS_LIMIT };
}

export const closeLinkSchema = z.object({ linkId: z.uuid() });

/** Closes a link for good: its author, or a files.manage holder when it opens something shared. */
export async function closeLink(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof closeLinkSchema>,
  now: Date = new Date(),
): Promise<void> {
  // Not files.link.create: whoever lost that right may still close what they made.
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const { linkId } = closeLinkSchema.parse(input);
  await db.transaction(async (tx) => {
    const row = await links.selectLink(tx, linkId);
    const mine = row?.createdBy === userId;
    if (!row || !(mine || (can(ctx, "files.manage") && (await links.targetIsShared(tx, row))))) {
      throw new NotFound();
    }
    // Closed already (by a colleague, or by itself): that is what was asked for.
    if (!(await links.closeLink(tx, linkId, userId, now))) return;
    await recordAudit(tx, ctx, {
      action: "files.link.close",
      entityType: LINK,
      entityId: linkId,
      before: null,
      after: null,
    });
  });
}

/** Nightly (worker): forgets password tries after a day, and ended links and their record after a year. */
export async function sweepLinks(
  db: Db,
  ctx: ActorContext,
  now: Date = new Date(),
): Promise<{ tries: number; events: number; links: number }> {
  authorize(ctx, "files.manage");
  return db.transaction((tx) =>
    links.deleteOldLinkRecords(tx, {
      tries: new Date(now.getTime() - TRY_KEPT_MS),
      records: new Date(now.getTime() - RECORD_KEPT_MS),
    }),
  );
}
