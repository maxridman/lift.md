import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  describeFiles,
  fileDownloadUrl,
  type FileSummary,
  type ObjectStorage,
  type UploadPolicy,
  type UploadType,
} from "@/modules/documents";
import { type ActorContext, can, type PermissionCode } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import * as q from "../db/files";
import { allows, effectiveLevel, type Level, LEVELS, type Space, SPACES } from "../engine/access";

/**
 * Files (M9, ADR-070): My Files (private, the owner's alone) and Shared
 * Files (folders whose rights are set on the top folder). The bytes go
 * through the documents module: direct upload, verification and malware
 * scan, then a short-lived download URL. Every change writes an audit row
 * without names (a file or folder name can be personal data).
 */

/** Types a user may keep in Files (documents' allowlist and per-type limits). */
const FILE_TYPES: readonly UploadType[] = [
  "pdf",
  "jpg",
  "png",
  "webp",
  "heic",
  "mp4",
  "mov",
  "xlsx",
  "docx",
  "pptx",
];

export const PRIVATE_FILES: UploadPolicy = {
  ownerModule: "files",
  permission: "files.private",
  allowedTypes: FILE_TYPES,
};
export const SHARED_FILES: UploadPolicy = {
  ownerModule: "files",
  permission: "files.shared",
  allowedTypes: FILE_TYPES,
};

/** Who may download files kept in Files (the folder check comes first, in `entryDownload`). */
const DOWNLOAD_ACCESS = { files: ["files.private", "files.shared", "files.manage"] } as const;
const FILE_PERMISSIONS: readonly PermissionCode[] = [
  "files.private",
  "files.shared",
  "files.manage",
];

const FOLDER = "files_folder";
const ENTRY = "files_entry";

const spaceSchema = z.enum(SPACES);
const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/[\\/\p{Cc}]/u.test(v), { message: "invalid_name" });

function userOf(ctx: ActorContext): string {
  if (ctx.kind !== "user") throw new Forbidden();
  return ctx.userId;
}

function authorizeFiles(ctx: ActorContext): void {
  if (!FILE_PERMISSIONS.some((c) => can(ctx, c))) throw new Forbidden("files.private");
}

function viewer(ctx: ActorContext, userId: string) {
  return {
    userId,
    canPrivate: can(ctx, "files.private"),
    canShared: can(ctx, "files.shared"),
    canManage: can(ctx, "files.manage"),
  };
}

interface Resolved {
  space: Space;
  ownerId: string | null;
  folder: q.FolderRow | null;
  level: Level;
}

const isSharedTop = (r: Resolved) =>
  r.space === "shared" && r.folder !== null && r.folder.rootId === r.folder.id;

/**
 * The place and the viewer's level there, or 404: a folder the viewer may
 * not see is reported as missing (another user's private folder included).
 */
async function resolve(
  db: DbExecutor,
  ctx: ActorContext,
  userId: string,
  space: Space,
  folderId: string | null,
): Promise<Resolved> {
  const who = viewer(ctx, userId);
  if (folderId === null) {
    if (space === "private") {
      const level = effectiveLevel({ space, ownerId: userId, grant: null, viewer: who });
      if (!level) throw new NotFound();
      return { space, ownerId: userId, folder: null, level };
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

function need(r: Resolved, level: Level): void {
  if (!allows(r.level, level)) throw new Forbidden();
}

const placeSchema = z.object({ space: spaceSchema, folderId: z.uuid().nullable().default(null) });

export interface FolderItem {
  id: string;
  name: string;
  createdAt: Date;
  /** The viewer's level, on shared top folders (rights are set there). */
  level: Level | null;
}

export interface EntryItem {
  id: string;
  fileId: string;
  createdBy: string;
  createdAt: Date;
  /** Null while the upload is being checked (verification and scan). */
  file: FileSummary | null;
}

export interface FolderView {
  space: Space;
  folder: { id: string; name: string; isTop: boolean } | null;
  path: { id: string; name: string }[];
  level: Level;
  folders: FolderItem[];
  entries: EntryItem[];
}

/** What is in a place: the top of My Files, the top of Shared Files, or a folder. */
export async function listFolder(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof placeSchema>,
): Promise<FolderView> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const { space, folderId } = placeSchema.parse(input);
  const r = await resolve(db, ctx, userId, space, folderId);

  if (space === "shared" && folderId === null) {
    const who = viewer(ctx, userId);
    const tops = await q.selectSharedTops(db, userId, who.canManage);
    return {
      space,
      folder: null,
      path: [],
      level: r.level,
      folders: tops.flatMap((f) => {
        const level = effectiveLevel({ space, ownerId: null, grant: f.grant, viewer: who });
        return level ? [{ id: f.id, name: f.name, createdAt: f.createdAt, level }] : [];
      }),
      entries: [],
    };
  }

  const place = { space, ownerId: r.ownerId, folderId };
  const [folders, entries, path] = await Promise.all([
    q.selectFolders(db, place),
    q.selectEntries(db, place),
    folderId ? q.selectPath(db, folderId) : Promise.resolve([]),
  ]);
  const summaries = await describe(
    db,
    ctx,
    entries.map((e) => e.fileId),
  );
  return {
    space,
    folder: r.folder ? { id: r.folder.id, name: r.folder.name, isTop: isSharedTop(r) } : null,
    path,
    level: r.level,
    folders: folders.map((f) => ({ id: f.id, name: f.name, createdAt: f.createdAt, level: null })),
    entries: entries.map((e) => ({
      id: e.id,
      fileId: e.fileId,
      createdBy: e.createdBy,
      createdAt: e.createdAt,
      file: summaries.get(e.fileId) ?? null,
    })),
  };
}

async function describe(
  db: DbExecutor,
  ctx: ActorContext,
  fileIds: string[],
): Promise<Map<string, FileSummary>> {
  const permission = FILE_PERMISSIONS.find((p) => can(ctx, p));
  if (fileIds.length === 0 || !permission) return new Map();
  const rows = await describeFiles(db, ctx, { fileIds }, { ownerModule: "files", permission });
  return new Map(rows.map((f) => [f.id, f]));
}

function rethrowDuplicate(error: unknown): never {
  if (postgresError(error)?.code === "23505") throw new Conflict("folder_exists");
  throw error;
}

export const createFolderSchema = z.object({
  space: spaceSchema,
  parentId: z.uuid().nullable().default(null),
  name: nameSchema,
});

/** A new folder; a new shared top folder gives its creator `manage`. */
export async function createFolder(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createFolderSchema>,
): Promise<{ id: string }> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const data = createFolderSchema.parse(input);
  const id = newId();
  const sharedTop = data.space === "shared" && data.parentId === null;
  return db
    .transaction(async (tx) => {
      const r = await resolve(tx, ctx, userId, data.space, data.parentId);
      if (sharedTop && !can(ctx, "files.shared")) throw new Forbidden("files.shared");
      if (!sharedTop) need(r, "write");
      await q.insertFolder(tx, {
        id,
        space: data.space,
        ownerId: data.space === "private" ? r.ownerId : null,
        parentId: data.parentId,
        rootId: data.space === "private" ? null : sharedTop ? id : (r.folder?.rootId ?? null),
        name: data.name,
        createdBy: userId,
      });
      if (sharedTop) {
        await q.upsertGrant(tx, { folderId: id, userId, level: "manage", grantedBy: userId });
      }
      await recordAudit(tx, ctx, {
        action: "files.folder.create",
        entityType: FOLDER,
        entityId: id,
        before: null,
        after: { space: data.space, parentId: data.parentId },
      });
      return { id };
    })
    .catch(rethrowDuplicate);
}

export const renameFolderSchema = z.object({
  space: spaceSchema,
  folderId: z.uuid(),
  name: nameSchema,
});

/** Renames a folder: writers inside a shared folder, its managers for a shared top folder. */
export async function renameFolder(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof renameFolderSchema>,
): Promise<void> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const data = renameFolderSchema.parse(input);
  await db
    .transaction(async (tx) => {
      const r = await resolve(tx, ctx, userId, data.space, data.folderId);
      need(r, isSharedTop(r) ? "manage" : "write");
      if (!(await q.renameFolder(tx, data.folderId, data.name))) throw new NotFound();
      await recordAudit(tx, ctx, {
        action: "files.folder.rename",
        entityType: FOLDER,
        entityId: data.folderId,
        before: null,
        after: null,
      });
    })
    .catch(rethrowDuplicate);
}

export const deleteFolderSchema = z.object({ space: spaceSchema, folderId: z.uuid() });

/** Moves a folder and everything in it to the bin (kept 30 days). */
export async function deleteFolder(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof deleteFolderSchema>,
  now: Date = new Date(),
): Promise<void> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const data = deleteFolderSchema.parse(input);
  await db.transaction(async (tx) => {
    const r = await resolve(tx, ctx, userId, data.space, data.folderId);
    need(r, isSharedTop(r) ? "manage" : "write");
    const binned = await q.binFolder(tx, data.folderId, userId, now);
    if (binned === 0) throw new NotFound();
    await recordAudit(tx, ctx, {
      action: "files.folder.delete",
      entityType: FOLDER,
      entityId: data.folderId,
      before: null,
      after: { folders: binned },
    });
  });
}

export const addFilesSchema = z.object({
  space: spaceSchema,
  folderId: z.uuid().nullable().default(null),
  fileIds: z.array(z.uuid()).min(1).max(50),
});

/** Puts files this user uploaded (owner module `files`) into a place they may write to. */
export async function addFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addFilesSchema>,
): Promise<{ ids: string[] }> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const data = addFilesSchema.parse(input);
  const fileIds = [...new Set(data.fileIds)];
  return db.transaction(async (tx) => {
    const r = await resolve(tx, ctx, userId, data.space, data.folderId);
    if (data.space === "shared" && data.folderId === null) throw new Conflict("folder_required");
    need(r, "write");
    await assertAttachable(
      tx,
      ctx,
      { fileIds },
      data.space === "private" ? PRIVATE_FILES : SHARED_FILES,
    );
    if ((await q.selectFilesWithEntries(tx, fileIds)).length > 0) {
      throw new Conflict("file_already_added");
    }
    const rows = fileIds.map((fileId) => ({
      id: newId(),
      space: data.space,
      ownerId: data.space === "private" ? r.ownerId : null,
      folderId: data.folderId,
      fileId,
      createdBy: userId,
    }));
    await q.insertEntries(tx, rows);
    for (const row of rows) {
      await recordAudit(tx, ctx, {
        action: "files.entry.add",
        entityType: ENTRY,
        entityId: row.id,
        before: null,
        after: { space: row.space, folderId: row.folderId, fileId: row.fileId },
      });
    }
    return { ids: rows.map((x) => x.id) };
  });
}

export const entrySchema = z.object({ entryId: z.uuid() });

async function resolveEntry(db: DbExecutor, ctx: ActorContext, userId: string, entryId: string) {
  const row = await q.selectLiveEntry(db, entryId);
  if (!row) throw new NotFound();
  if (row.space === "private" && row.ownerId !== userId) throw new NotFound();
  const r = await resolve(db, ctx, userId, row.space as Space, row.folderId);
  return { row, r };
}

/** A 10-minute download URL of a checked file the viewer may read. */
export async function entryDownload(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: z.input<typeof entrySchema>,
): Promise<{ url: string; mimeType: string; originalName: string }> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const { entryId } = entrySchema.parse(input);
  const { row, r } = await resolveEntry(db, ctx, userId, entryId);
  need(r, "read");
  return fileDownloadUrl(db, ctx, storage, { fileId: row.fileId }, DOWNLOAD_ACCESS);
}

/** Moves a file to the bin (kept 30 days). */
export async function deleteEntry(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof entrySchema>,
  now: Date = new Date(),
): Promise<void> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const { entryId } = entrySchema.parse(input);
  await db.transaction(async (tx) => {
    const { r } = await resolveEntry(tx, ctx, userId, entryId);
    need(r, "write");
    if (!(await q.binEntry(tx, entryId, userId, now))) throw new NotFound();
    await recordAudit(tx, ctx, {
      action: "files.entry.delete",
      entityType: ENTRY,
      entityId: entryId,
      before: null,
      after: null,
    });
  });
}

export const rightsFolderSchema = z.object({ folderId: z.uuid() });

async function resolveTop(db: DbExecutor, ctx: ActorContext, userId: string, folderId: string) {
  const r = await resolve(db, ctx, userId, "shared", folderId);
  if (!isSharedTop(r)) throw new NotFound();
  need(r, "manage");
  return r;
}

/** The rights on a shared top folder, for its managers and files.manage holders. */
export async function listRights(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof rightsFolderSchema>,
): Promise<{ userId: string; level: Level }[]> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const { folderId } = rightsFolderSchema.parse(input);
  await resolveTop(db, ctx, userId, folderId);
  return q.selectGrants(db, folderId);
}

export const setRightSchema = z.object({
  folderId: z.uuid(),
  userId: z.uuid(),
  level: z.enum(LEVELS),
});

/** Gives a user read, write or manage on a shared top folder and everything in it. */
export async function setRight(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setRightSchema>,
): Promise<void> {
  authorizeFiles(ctx);
  const me = userOf(ctx);
  const data = setRightSchema.parse(input);
  await db.transaction(async (tx) => {
    await resolveTop(tx, ctx, me, data.folderId);
    const before = await q.selectGrant(tx, data.folderId, data.userId);
    await q.upsertGrant(tx, {
      folderId: data.folderId,
      userId: data.userId,
      level: data.level,
      grantedBy: me,
    });
    await recordAudit(tx, ctx, {
      action: "files.right.set",
      entityType: FOLDER,
      entityId: data.folderId,
      before: before ? { userId: data.userId, level: before } : null,
      after: { userId: data.userId, level: data.level },
    });
  });
}

export const removeRightSchema = z.object({ folderId: z.uuid(), userId: z.uuid() });

/** Takes a user's right on a shared top folder away. */
export async function removeRight(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof removeRightSchema>,
): Promise<void> {
  authorizeFiles(ctx);
  const me = userOf(ctx);
  const data = removeRightSchema.parse(input);
  await db.transaction(async (tx) => {
    await resolveTop(tx, ctx, me, data.folderId);
    const before = await q.selectGrant(tx, data.folderId, data.userId);
    if (!before) throw new NotFound();
    await q.deleteGrant(tx, data.folderId, data.userId);
    await recordAudit(tx, ctx, {
      action: "files.right.remove",
      entityType: FOLDER,
      entityId: data.folderId,
      before: { userId: data.userId, level: before },
      after: null,
    });
  });
}
