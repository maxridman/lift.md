import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { purgeFiles } from "@/modules/documents";
import { type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError } from "@/platform/db/transaction";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import * as bin from "../db/bin";
import * as q from "../db/files";
import { allows, effectiveLevel, type Level, type Space } from "../engine/access";
import {
  authorizeFiles,
  describe,
  ENTRY,
  FOLDER,
  MAX_DEPTH,
  need,
  resolve,
  userOf,
  viewer,
} from "./place";

/**
 * The bin of Files (ADR-111). A person sees and restores what they may
 * delete: their own My Files, shared folders where they hold `delete` (what a
 * deleted top folder leaves behind: `manage`), all of
 * them with `files.manage`. Reading other people's My Files
 * (files.private.read_all) never reaches their bin. Items stay for 30 days;
 * then the nightly purge removes them and their bytes for good.
 */
export const BIN_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The most folders, and the most files, the bin shows. */
const BIN_LIMIT = 200;
const PURGE_BATCH = 200;
/** The purge comes this much later than the last restore, so the two never meet. */
const PURGE_GRACE_MS = 60 * 60 * 1000;

/** Items binned at or before this moment have expired. */
const cutoffAt = (now: Date) => new Date(now.getTime() - BIN_DAYS * DAY_MS);

export interface BinItem {
  kind: "folder" | "file";
  id: string;
  space: Space;
  /** Null for a file that can't be served (its check failed). */
  name: string | null;
  mimeType: string | null;
  /** The folder it was in; null at the top of its section. */
  from: string | null;
  deletedAt: Date;
  /** User id. */
  deletedBy: string;
  /** Days until it is deleted for good, at least 1. */
  daysLeft: number;
  /** Nothing of its shared folder is left: restoring asks where to put it. */
  needsFolder: boolean;
}

export interface BinView {
  items: BinItem[];
  /** There is more in the bin than shown. */
  more: boolean;
}

/** What the viewer may bring back, newest first. */
export async function listBin(db: Db, ctx: ActorContext, now: Date = new Date()): Promise<BinView> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const who = viewer(ctx, userId);
  const scope: bin.BinScope = {
    userId,
    ownFiles: who.canPrivate,
    shared: who.canManage ? "all" : who.canShared ? "granted" : "none",
  };
  const cutoff = cutoffAt(now);
  const [folders, entries] = await Promise.all([
    bin.selectBinnedFolders(db, scope, cutoff, BIN_LIMIT + 1),
    bin.selectBinnedEntries(db, scope, cutoff, BIN_LIMIT + 1),
  ]);
  const shown = [
    ...folders.slice(0, BIN_LIMIT).map((row) => ({ kind: "folder" as const, row })),
    ...entries.slice(0, BIN_LIMIT).map((row) => ({ kind: "file" as const, row })),
  ];
  const files = await describe(
    db,
    ctx,
    shown.flatMap(({ row }) => (row.fileId ? [row.fileId] : [])),
  );
  const items = shown.map(({ kind, row }): BinItem => {
    const file = row.fileId ? files.get(row.fileId) : undefined;
    return {
      kind,
      id: row.id,
      space: row.space as Space,
      name: kind === "folder" ? row.name : (file?.name ?? null),
      mimeType: file?.mimeType ?? null,
      from: row.from,
      deletedAt: row.deletedAt,
      deletedBy: row.deletedBy,
      daysLeft: Math.ceil((row.deletedAt.getTime() - cutoff.getTime()) / DAY_MS),
      needsFolder: row.rootGone,
    };
  });
  return {
    items: items.sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime()),
    more: folders.length > BIN_LIMIT || entries.length > BIN_LIMIT,
  };
}

/**
 * Restoring needs `delete`; a shared top folder needs its manager, and so
 * does what was in one that is gone, because it then goes to another folder.
 */
const neededFor = (root: { lives: boolean } | null, top: boolean): Level =>
  top || (root && !root.lives) ? "manage" : "delete";

/** The viewer's right to a binned item, or 404: what they may not see is reported as missing. */
async function needInBin(
  tx: DbExecutor,
  ctx: ActorContext,
  userId: string,
  item: { space: string; ownerId: string | null; rootId: string | null },
  level: Level,
): Promise<void> {
  const space = item.space as Space;
  const held = effectiveLevel({
    space,
    ownerId: item.ownerId,
    grant: item.rootId ? await q.selectGrant(tx, item.rootId, userId) : null,
    viewer: viewer(ctx, userId),
  });
  // Another person's bin is nobody's business, a reader of their My Files included.
  if (!held || (space === "private" && item.ownerId !== userId)) throw new NotFound();
  if (!allows(held, level)) throw new Forbidden();
}

interface Destination {
  folderId: string | null;
  rootId: string | null;
}

/**
 * Where a binned item goes: its folder, or the nearest living one above it;
 * the top of My Files when none lives. A shared item always has a folder, so
 * without a living one the person says which (they need `write` there).
 */
async function destination(
  tx: DbExecutor,
  ctx: ActorContext,
  userId: string,
  item: { space: string; parentId: string | null; toFolderId: string | null },
): Promise<Destination> {
  // Each round finds a folder further up, if someone bins the last one meanwhile.
  for (let i = 0; item.parentId && i <= MAX_DEPTH; i++) {
    const living = await bin.selectNearestLiving(tx, item.parentId);
    if (!living) break;
    if (await q.lockLiveFolder(tx, living.id)) {
      return { folderId: living.id, rootId: living.rootId };
    }
  }
  if (item.space === "private") return { folderId: null, rootId: null };
  if (!item.toFolderId) throw new Conflict("restore_folder_required");
  const picked = await resolve(tx, ctx, userId, "shared", item.toFolderId);
  need(picked, "write");
  if (!(await q.lockLiveFolder(tx, item.toFolderId))) throw new NotFound();
  return { folderId: item.toFolderId, rootId: picked.folder!.rootId };
}

const NAME_MAX = 200;

/** The folder's name, or "name (2)" and on when a living folder there has it. */
async function freeName(
  tx: DbExecutor,
  row: q.FolderRow,
  parentId: string | null,
): Promise<string> {
  let name = row.name;
  for (let n = 2; await bin.nameTaken(tx, row, parentId, name); n++) {
    const suffix = ` (${n})`;
    // By characters, so a cut never splits one in two.
    name = [...row.name].slice(0, NAME_MAX - suffix.length).join("") + suffix;
  }
  return name;
}

/** Someone took the name, or added the file, at the same moment. */
function rethrowTaken(error: unknown): never {
  const pg = postgresError(error);
  if (pg?.code !== "23505") throw error;
  throw new Conflict(
    pg.constraint === "entry_file_live_uq" ? "file_already_added" : "folder_exists",
  );
}

export const restoreFolderSchema = z.object({
  folderId: z.uuid(),
  /** Where to put it when no folder above it lives (shared folders). */
  toFolderId: z.uuid().nullable().default(null),
});

/** Brings a folder back with what was deleted with it. */
export async function restoreFolder(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof restoreFolderSchema>,
  now: Date = new Date(),
): Promise<{ folderId: string | null; name: string }> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const data = restoreFolderSchema.parse(input);
  return db
    .transaction(async (tx) => {
      const row = await bin.lockBinnedFolder(tx, data.folderId, cutoffAt(now));
      if (!row) throw new NotFound();
      const top = row.space === "shared" && row.rootId === row.id;
      const root = await bin.selectRoot(tx, row.id);
      await needInBin(tx, ctx, userId, row, neededFor(root, top));
      const to = top
        ? { folderId: null, rootId: row.id }
        : await destination(tx, ctx, userId, { ...row, toFolderId: data.toFolderId });
      if (to.folderId && to.folderId !== row.parentId) {
        const depth = (await q.selectPath(tx, to.folderId)).length;
        if (depth + (await bin.selectHeight(tx, row.id)) > MAX_DEPTH) {
          throw new Conflict("folder_too_deep");
        }
      }
      const name = await freeName(tx, row, to.folderId);
      const done = await bin.unbinFolder(tx, row, {
        parentId: to.folderId,
        rootId: to.rootId,
        name,
      });
      await recordAudit(tx, ctx, {
        action: "files.folder.restore",
        entityType: FOLDER,
        entityId: row.id,
        before: { parentId: row.parentId, rootId: row.rootId },
        after: { parentId: to.folderId, rootId: to.rootId, renamed: name !== row.name, ...done },
      });
      return { folderId: to.folderId, name };
    })
    .catch(rethrowTaken);
}

export const restoreEntrySchema = z.object({
  entryId: z.uuid(),
  /** Where to put it when no folder above it lives (shared folders). */
  toFolderId: z.uuid().nullable().default(null),
});

/** Brings a file back. */
export async function restoreEntry(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof restoreEntrySchema>,
  now: Date = new Date(),
): Promise<{ folderId: string | null }> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const data = restoreEntrySchema.parse(input);
  return db
    .transaction(async (tx) => {
      const row = await bin.lockBinnedEntry(tx, data.entryId, cutoffAt(now));
      if (!row) throw new NotFound();
      const root = row.folderId ? await bin.selectRoot(tx, row.folderId) : null;
      await needInBin(
        tx,
        ctx,
        userId,
        { ...row, rootId: root?.id ?? null },
        neededFor(root, false),
      );
      const to = await destination(tx, ctx, userId, {
        space: row.space,
        parentId: row.folderId,
        toFolderId: data.toFolderId,
      });
      await bin.unbinEntry(tx, row.id, to.folderId);
      await recordAudit(tx, ctx, {
        action: "files.entry.restore",
        entityType: ENTRY,
        entityId: row.id,
        before: { folderId: row.folderId },
        after: { folderId: to.folderId },
      });
      return { folderId: to.folderId };
    })
    .catch(rethrowTaken);
}

export interface PurgeResult {
  entries: number;
  folders: number;
  /** Files whose bytes were queued for removal (or would be at most, when counting). */
  files: number;
}

/**
 * The nightly purge (worker): deletes what was binned 30 days ago or
 * earlier, files first, and queues the removal of bytes nothing else uses.
 * `count` changes nothing.
 */
export async function purgeBin(
  db: Db,
  ctx: ActorContext,
  options: { mode: "count" | "on" },
  now: Date = new Date(),
): Promise<PurgeResult> {
  authorize(ctx, "files.manage");
  const cutoff = new Date(cutoffAt(now).getTime() - PURGE_GRACE_MS);
  if (options.mode === "count") {
    const expired = await bin.countExpired(db, cutoff);
    return { ...expired, files: expired.entries };
  }
  let entries = 0;
  let files = 0;
  for (;;) {
    const batch = await db.transaction(async (tx) => {
      const gone = await bin.deleteExpiredEntries(tx, cutoff, PURGE_BATCH);
      const fileIds = [...new Set(gone.map((e) => e.fileId))];
      const used = new Set(await q.selectFilesWithEntries(tx, fileIds));
      const queued = await purgeFiles(
        tx,
        ctx,
        { fileIds: fileIds.filter((id) => !used.has(id)), ownerModule: "files" },
        "files.manage",
        now,
      );
      for (const e of gone) {
        await recordAudit(tx, ctx, {
          action: "files.entry.purge",
          entityType: ENTRY,
          entityId: e.id,
          before: { fileId: e.fileId },
          after: null,
        });
      }
      return { entries: gone.length, files: queued };
    });
    entries += batch.entries;
    files += batch.files;
    if (batch.entries < PURGE_BATCH) break;
  }
  const folders = await db.transaction(async (tx) => {
    const gone = await bin.deleteExpiredFolders(tx, cutoff);
    for (const id of gone) {
      await recordAudit(tx, ctx, {
        action: "files.folder.purge",
        entityType: FOLDER,
        entityId: id,
        before: null,
        after: null,
      });
    }
    return gone.length;
  });
  return { entries, folders, files };
}
