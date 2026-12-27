import { recordAudit } from "@/modules/audit";
import { fileDownloadUrl, type ObjectStorage } from "@/modules/documents";
import { notifyUsers } from "@/modules/notifications";
import { type ActorContext, systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { NotFound } from "@/platform/problem";

import * as q from "../db/files";
import * as links from "../db/links";
import {
  isLinkToken,
  linkState,
  OPEN_MS,
  PASSWORD_MAX,
  TRIES_IN_TOTAL,
  TRIES_PER_WINDOW,
  TRY_WINDOW_MS,
} from "../engine/link";
import {
  cookieOpens,
  linkPasswordMatches,
  linkTokenHash,
  openCookie,
  visitorHash,
} from "./link-secret";
import { authorOf, type LinkTarget, shareableTarget } from "./link-target";
import { LINK } from "./links";
import { describe, DOWNLOAD_ACCESS } from "./place";

/**
 * External links, for the visitor (ADR-111, step 4). There is no signed-in
 * actor here: the address and the password are the credential, and what
 * they open is read with the rights the link's author has at that moment.
 * Every call checks the whole chain again. Unknown, expired, closed and
 * stopped links are one answer, `gone`.
 */
const DOWNLOAD_URL_SECONDS = 5 * 60;

interface Working {
  link: links.LinkRow;
  author: ActorContext;
  target: LinkTarget;
}

async function workingLink(db: Db, token: string, now: Date): Promise<Working | null> {
  if (!isLinkToken(token)) return null;
  const link = await links.selectLinkByToken(db, linkTokenHash(token));
  if (!link || linkState(link, now) !== "active") return null;
  const author = await authorOf(db, link, now);
  const target = author && (await shareableTarget(db, author, link.createdBy, link));
  return target ? { link, author, target } : null;
}

export type OpenResult =
  | { status: "gone" }
  | { status: "wrong" }
  | { status: "wait" }
  | { status: "open"; cookie: string; until: Date };

/** Tries a password; the right one answers with a cookie value for this link only. */
export async function openLink(
  db: Db,
  input: { token: string; password: string; ip: string | undefined },
  now: Date = new Date(),
): Promise<OpenResult> {
  const found = await workingLink(db, input.token, now);
  if (!found) return { status: "gone" };
  const { link, author } = found;
  const visitor = visitorHash(link, input.ip);
  // Counted first, so a refused try costs no hashing and parallel tries can't slip past.
  const allowed = await db.transaction((tx) =>
    links.reserveTry(tx, link.id, visitor, now, {
      perWindow: TRIES_PER_WINDOW,
      windowMs: TRY_WINDOW_MS,
      total: TRIES_IN_TOTAL,
    }),
  );
  // Usually the visitor's own limit. At the link's, it closes here if the last wrong try didn't get to it.
  if (!allowed) return { status: (await lockIfGuessed(db, link, author, now)) ? "gone" : "wait" };
  const password = input.password.trim();
  const right =
    password.length <= PASSWORD_MAX && (await linkPasswordMatches(password, link.passwordHash));
  if (right) {
    const open = await db.transaction(async (tx) => {
      if (!(await links.lockOpenLink(tx, link.id))) return false;
      await links.forgiveTry(tx, link.id, visitor);
      await links.insertEvent(tx, {
        id: newId(),
        linkId: link.id,
        kind: "opened",
        entryId: null,
        at: now,
      });
      return true;
    });
    if (!open) return { status: "gone" };
    const until = new Date(Math.min(now.getTime() + OPEN_MS, link.expiresAt.getTime()));
    return { status: "open", cookie: openCookie(link, until), until };
  }
  return { status: (await lockIfGuessed(db, link, author, now)) ? "gone" : "wrong" };
}

/** Closes the link after too many wrong passwords and tells its author. */
async function lockIfGuessed(
  db: Db,
  link: links.LinkRow,
  author: ActorContext,
  now: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const row = await links.lockOpenLink(tx, link.id);
    if (!row) return true;
    if (row.failedAttempts < TRIES_IN_TOTAL) return false;
    await links.closeLink(tx, link.id, null, now);
    await recordAudit(tx, systemActor("worker:files.link", [], { requestId: newId() }), {
      action: "files.link.lock",
      entityType: LINK,
      entityId: link.id,
      before: null,
      after: { failedAttempts: row.failedAttempts },
    });
    await notifyUsers(tx, author, {
      template: "files.link.locked",
      userIds: [link.createdBy],
      data: { recipient: link.recipient },
    });
    return true;
  });
}

export interface LinkFile {
  /** The entry. */
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export type LinkView =
  | { status: "gone" }
  /** Asks for the password; nothing about what is behind it. */
  | { status: "locked" }
  | {
      status: "open";
      expiresAt: Date;
      name: string;
      /** From the link's folder down to the open one; empty for a file. */
      path: { id: string; name: string }[];
      folders: { id: string; name: string }[];
      files: LinkFile[];
    };

/** What the page of a link shows; `folderId` is a folder inside the link's own. */
export async function viewLink(
  db: Db,
  input: { token: string; cookie: string | undefined; folderId: string | null },
  now: Date = new Date(),
): Promise<LinkView> {
  const found = await workingLink(db, input.token, now);
  if (!found) return { status: "gone" };
  const { link, author, target } = found;
  if (!cookieOpens(link, input.cookie, now)) return { status: "locked" };
  const base = { status: "open", expiresAt: link.expiresAt } as const;
  if (target.kind === "file") {
    const { file } = target;
    if (!file) return { status: "gone" };
    const { name, mimeType, sizeBytes } = file;
    return {
      ...base,
      name,
      path: [],
      folders: [],
      files: [{ id: target.id, name, mimeType, sizeBytes }],
    };
  }
  const inside = input.folderId ? await pathInside(db, target.id, input.folderId) : null;
  // A folder deleted or moved away meanwhile: the link's own folder instead.
  const path = inside ?? [{ id: target.id, name: target.name }];
  const place = {
    space: target.space,
    ownerId: target.ownerId,
    folderId: path[path.length - 1]!.id,
  };
  const [folders, entries] = await Promise.all([
    q.selectFolders(db, place),
    q.selectEntries(db, place),
  ]);
  const described = await describe(
    db,
    author,
    entries.map((e) => e.fileId),
  );
  return {
    ...base,
    name: target.name,
    path,
    folders: folders.map((f) => ({ id: f.id, name: f.name })),
    files: entries.flatMap((e) => {
      const f = described.get(e.fileId);
      return f ? [{ id: e.id, name: f.name, mimeType: f.mimeType, sizeBytes: f.sizeBytes }] : [];
    }),
  };
}

/** The path from the link's folder to a live folder in it, or null when it isn't in it. */
async function pathInside(db: Db, rootId: string, folderId: string) {
  if (!(await q.selectLiveFolder(db, folderId))) return null;
  const path = await q.selectPath(db, folderId);
  const from = path.findIndex((p) => p.id === rootId);
  return from < 0 ? null : path.slice(from);
}

export type LinkDownload = { status: "ok"; url: string } | { status: "gone" | "locked" | "file" };

/**
 * A storage address of one file of an open link, good for five minutes;
 * `file` when that file isn't there (or not checked, with `requireClean`).
 */
export async function downloadFromLink(
  db: Db,
  storage: ObjectStorage,
  input: { token: string; cookie: string | undefined; entryId: string },
  options: { requireClean: boolean },
  now: Date = new Date(),
): Promise<LinkDownload> {
  const found = await workingLink(db, input.token, now);
  if (!found) return { status: "gone" };
  const { link, author, target } = found;
  if (!cookieOpens(link, input.cookie, now)) return { status: "locked" };
  const fileId = await fileInside(db, target, input.entryId);
  if (!fileId) return { status: "file" };
  let url: string;
  try {
    ({ url } = await fileDownloadUrl(db, author, storage, { fileId }, DOWNLOAD_ACCESS, {
      download: true,
      requireClean: options.requireClean,
      expiresInSeconds: DOWNLOAD_URL_SECONDS,
    }));
  } catch (error) {
    if (error instanceof NotFound) return { status: "file" };
    throw error;
  }
  // Recorded before the address is handed out: no record, no file.
  const open = await db.transaction(async (tx) => {
    // One at a time per link, so the first download is told once; closed meanwhile: nothing.
    if (!(await links.lockOpenLink(tx, link.id))) return false;
    const first = !(await links.hasDownloads(tx, link.id));
    await links.insertEvent(tx, {
      id: newId(),
      linkId: link.id,
      kind: "downloaded",
      entryId: input.entryId,
      at: now,
    });
    if (first) {
      await notifyUsers(tx, author, {
        template: "files.link.downloaded",
        userIds: [link.createdBy],
        data: { recipient: link.recipient },
      });
    }
    return true;
  });
  return open ? { status: "ok", url } : { status: "gone" };
}

/** The documents file of an entry the link covers, or null. */
async function fileInside(db: Db, target: LinkTarget, entryId: string): Promise<string | null> {
  if (target.kind === "file") return target.id === entryId ? target.fileId : null;
  const row = await q.selectLiveEntry(db, entryId);
  if (!row?.folderId) return null;
  return (await pathInside(db, target.id, row.folderId)) ? row.fileId : null;
}
