import { describeFiles, type FileSummary } from "@/modules/documents";
import { type ActorContext, can, type PermissionCode } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { Forbidden, NotFound } from "@/platform/problem";

import * as q from "../db/files";
import { allows, effectiveLevel, type Level, type Space } from "../engine/access";

/** Who the viewer is in Files and what they may do in a place: shared by the services here. */
export const FILE_PERMISSIONS: readonly PermissionCode[] = [
  "files.private",
  "files.shared",
  "files.manage",
  "files.private.read_all",
];

/** Who may download files kept in Files (the folder check comes first). */
export const DOWNLOAD_ACCESS = {
  files: ["files.private", "files.shared", "files.manage", "files.private.read_all"],
} as const;

export const FOLDER = "files_folder";
export const ENTRY = "files_entry";

/** Folders nest at most this deep (the breadcrumb and the bin walk the tree). */
export const MAX_DEPTH = 20;

export function userOf(ctx: ActorContext): string {
  if (ctx.kind !== "user") throw new Forbidden();
  return ctx.userId;
}

export function authorizeFiles(ctx: ActorContext): void {
  if (!FILE_PERMISSIONS.some((c) => can(ctx, c))) throw new Forbidden("files.private");
}

export function viewer(ctx: ActorContext, userId: string) {
  return {
    userId,
    canPrivate: can(ctx, "files.private"),
    canShared: can(ctx, "files.shared"),
    canManage: can(ctx, "files.manage"),
    canReadPrivate: can(ctx, "files.private.read_all"),
  };
}

interface Resolved {
  space: Space;
  ownerId: string | null;
  folder: q.FolderRow | null;
  level: Level;
}

export const isSharedTop = (r: Resolved) =>
  r.space === "shared" && r.folder !== null && r.folder.rootId === r.folder.id;

/**
 * The place and the viewer's level there, or 404: a folder the viewer may
 * not see is reported as missing (another user's private folder included).
 */
export async function resolve(
  db: DbExecutor,
  ctx: ActorContext,
  userId: string,
  space: Space,
  folderId: string | null,
  /** Whose My Files, at its top; a folder knows its own owner. */
  ownerId: string = userId,
): Promise<Resolved> {
  const who = viewer(ctx, userId);
  if (folderId === null) {
    if (space === "private") {
      const level = effectiveLevel({ space, ownerId, grant: null, viewer: who });
      if (!level) throw new NotFound();
      return { space, ownerId, folder: null, level };
    }
    // The top of Shared Files: files.shared holders create top folders there.
    if (!who.canShared && !who.canManage) throw new NotFound();
    return { space, ownerId: null, folder: null, level: who.canShared ? "write" : "read" };
  }
  const row = await q.selectLiveFolder(db, folderId);
  if (!row || row.space !== space) throw new NotFound();
  const grant =
    row.space === "shared" && row.rootId ? await q.selectGrant(db, row.rootId, userId) : null;
  const level = effectiveLevel({ space, ownerId: row.ownerId, grant, viewer: who });
  if (!level) throw new NotFound();
  return { space, ownerId: row.ownerId, folder: row, level };
}

/** A live file and the viewer's level where it lies, or 404. */
export async function resolveEntry(
  db: DbExecutor,
  ctx: ActorContext,
  userId: string,
  entryId: string,
) {
  const row = await q.selectLiveEntry(db, entryId);
  if (!row) throw new NotFound();
  const space = row.space as Space;
  const r = await resolve(db, ctx, userId, space, row.folderId, row.ownerId ?? userId);
  return { row, r };
}

export function need(r: Resolved, level: Level): void {
  if (!allows(r.level, level)) throw new Forbidden();
}

/** `describeFiles` takes at most this many ids. */
const DESCRIBE_BATCH = 500;

export async function describe(
  db: DbExecutor,
  ctx: ActorContext,
  fileIds: string[],
): Promise<Map<string, FileSummary>> {
  const permission = FILE_PERMISSIONS.find((p) => can(ctx, p));
  if (fileIds.length === 0 || !permission) return new Map();
  const found = new Map<string, FileSummary>();
  for (let i = 0; i < fileIds.length; i += DESCRIBE_BATCH) {
    const batch = fileIds.slice(i, i + DESCRIBE_BATCH);
    const rows = await describeFiles(
      db,
      ctx,
      { fileIds: batch },
      { ownerModule: "files", permission },
    );
    for (const f of rows) found.set(f.id, f);
  }
  return found;
}
