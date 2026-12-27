import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listPermissionHolders, userNames } from "@/modules/identity";
import {
  assertAttachable,
  describeFiles,
  fileDownloadUrl,
  type FileSummary,
  type ObjectStorage,
  searchFileNames,
  type UploadPolicy,
  type UploadType,
} from "@/modules/documents";
import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import * as q from "../db/files";
import { allows, effectiveLevel, type Level, LEVELS, type Space, SPACES } from "../engine/access";

/**
 * Files (M9, ADR-070, ADR-111): My Files (private; the Global Admin may read
 * them) and Shared Files (folders whose rights are set on the top folder). The bytes go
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
  privateName: true,
};
export const SHARED_FILES: UploadPolicy = {
  ownerModule: "files",
  permission: "files.shared",
  allowedTypes: FILE_TYPES,
  privateName: true,
};

/** Who may download files kept in Files (the folder check comes first, in `entryDownload`). */
const DOWNLOAD_ACCESS = {
  files: ["files.private", "files.shared", "files.manage", "files.private.read_all"],
} as const;
const FILE_PERMISSIONS: readonly PermissionCode[] = [
  "files.private",
  "files.shared",
  "files.manage",
  "files.private.read_all",
];

const FOLDER = "files_folder";
const ENTRY = "files_entry";

const spaceSchema = z.enum(SPACES);
const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  // No slashes, control or format characters (bidi overrides spoof names), no "." or "..".
  .refine((v) => !/[\\/\p{Cc}\p{Cf}]/u.test(v) && v !== "." && v !== "..", {
    message: "invalid_name",
  });

/** Folders nest at most this deep (the breadcrumb and the bin walk the tree). */
const MAX_DEPTH = 20;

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
    canReadPrivate: can(ctx, "files.private.read_all"),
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

function need(r: Resolved, level: Level): void {
  if (!allows(r.level, level)) throw new Forbidden();
}

export const placeSchema = z.object({
  space: spaceSchema,
  folderId: z.uuid().nullable().default(null),
  /** The top of someone else's My Files (files.private.read_all). */
  ownerId: z.uuid().nullable().default(null),
});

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
  /** Whose My Files these are, when not the viewer's own. */
  owner: { id: string; name: string | null } | null;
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
  const { space, folderId, ownerId } = placeSchema.parse(input);
  const r = await resolve(db, ctx, userId, space, folderId, ownerId ?? userId);

  if (space === "shared" && folderId === null) {
    const who = viewer(ctx, userId);
    const tops = await q.selectSharedTops(db, userId, who.canManage);
    return {
      space,
      owner: null,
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
  const other = r.ownerId !== null && r.ownerId !== userId ? r.ownerId : null;
  const names = other ? await userNames(db, ctx, [other]) : null;
  return {
    space,
    owner: other ? { id: other, name: names?.get(other) ?? null } : null,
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

/** `describeFiles` takes at most this many ids. */
const DESCRIBE_BATCH = 500;

async function describe(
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

export interface SubfolderItem {
  id: string;
  name: string;
  hasFolders: boolean;
}

/** One level of the folder tree: the folders directly in a place the viewer may read. */
export async function listSubfolders(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof placeSchema>,
): Promise<SubfolderItem[]> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const { space, folderId, ownerId } = placeSchema.parse(input);
  const r = await resolve(db, ctx, userId, space, folderId, ownerId ?? userId);
  const folders =
    space === "shared" && folderId === null
      ? // files.shared gone, the grants say nothing (engine/access.ts).
        await q.selectSharedTops(db, userId, can(ctx, "files.manage"))
      : await q.selectFolders(db, { space, ownerId: r.ownerId, folderId });
  const parents = await q.selectParents(
    db,
    folders.map((f) => f.id),
  );
  return folders.map((f) => ({ id: f.id, name: f.name, hasFolders: parents.has(f.id) }));
}

/** Whose My Files hold something, the viewer's own aside (files.private.read_all; leavers too). */
export async function listPrivateOwners(
  db: Db,
  ctx: ActorContext,
): Promise<{ id: string; name: string | null }[]> {
  authorize(ctx, "files.private.read_all");
  const me = userOf(ctx);
  const ids = (await q.selectPrivateOwners(db)).filter((id) => id !== me);
  const names = await userNames(db, ctx, ids);
  return ids
    .map((id) => ({ id, name: names.get(id) ?? null }))
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
}

/** The most files, and the most folders, one search shows. */
const SEARCH_LIMIT = 100;

export const searchFilesSchema = z.object({ query: z.string().trim().min(1).max(100) });

export interface FoundPlace {
  space: Space;
  folder: { id: string; name: string } | null;
}

export interface FilesFound {
  folders: { id: string; name: string; createdAt: Date; space: Space }[];
  entries: { id: string; createdAt: Date; file: FileSummary; place: FoundPlace }[];
  /** There are more matches than shown. */
  more: boolean;
}

/**
 * Folders and files by name, in the viewer's own My Files and the shared
 * folders they may open. Other people's My Files are not searched, for the
 * Global Admin either: those are opened one person at a time.
 */
export async function searchFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof searchFilesSchema>,
): Promise<FilesFound> {
  authorizeFiles(ctx);
  const userId = userOf(ctx);
  const { query } = searchFilesSchema.parse(input);
  const who = viewer(ctx, userId);
  const scope: q.SearchScope = {
    userId,
    ownFiles: who.canPrivate,
    shared: who.canManage ? "all" : who.canShared ? "granted" : "none",
  };
  const [folders, inScope] = await Promise.all([
    q.searchFolders(db, scope, query, SEARCH_LIMIT + 1),
    q.selectEntriesInScope(db, scope),
  ]);
  const byFile = new Map(inScope.map((e) => [e.fileId, e]));
  const files = await searchFileNames(
    db,
    ctx,
    { fileIds: [...byFile.keys()], query, limit: SEARCH_LIMIT + 1 },
    { ownerModule: "files", permission: FILE_PERMISSIONS.find((p) => can(ctx, p))! },
  );
  return {
    folders: folders.slice(0, SEARCH_LIMIT).map((f) => ({
      id: f.id,
      name: f.name,
      createdAt: f.createdAt,
      space: f.space as Space,
    })),
    entries: files.slice(0, SEARCH_LIMIT).flatMap((file) => {
      const e = byFile.get(file.id);
      if (!e) return [];
      const folder =
        e.folderId && e.folderName !== null ? { id: e.folderId, name: e.folderName } : null;
      return [
        { id: e.id, createdAt: e.createdAt, file, place: { space: e.space as Space, folder } },
      ];
    }),
    more: folders.length > SEARCH_LIMIT || files.length > SEARCH_LIMIT,
  };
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
      if (data.parentId) {
        if (!(await q.lockLiveFolder(tx, data.parentId))) throw new NotFound();
        if ((await q.selectPath(tx, data.parentId)).length >= MAX_DEPTH) {
          throw new Conflict("folder_too_deep");
        }
      }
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

/** Moves a folder and everything in it to the bin (kept 30 days); a shared top folder needs its manager. */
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
    need(r, isSharedTop(r) ? "manage" : "delete");
    await q.lockTree(tx, data.folderId);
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
  return db
    .transaction(async (tx) => {
      const r = await resolve(tx, ctx, userId, data.space, data.folderId);
      if (data.space === "shared" && data.folderId === null) throw new Conflict("folder_required");
      need(r, "write");
      if (data.folderId && !(await q.lockLiveFolder(tx, data.folderId))) throw new NotFound();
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
    })
    .catch((error: unknown) => {
      // Two adds of one file at once: the live-entry unique index decides.
      if (postgresError(error)?.code === "23505") throw new Conflict("file_already_added");
      throw error;
    });
}

export const entrySchema = z.object({ entryId: z.uuid() });

async function resolveEntry(db: DbExecutor, ctx: ActorContext, userId: string, entryId: string) {
  const row = await q.selectLiveEntry(db, entryId);
  if (!row) throw new NotFound();
  const space = row.space as Space;
  const r = await resolve(db, ctx, userId, space, row.folderId, row.ownerId ?? userId);
  return { row, r };
}

/** A 10-minute download URL of a checked file the viewer may read; from someone else's My Files it is audited. */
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
  const link = await fileDownloadUrl(db, ctx, storage, { fileId: row.fileId }, DOWNLOAD_ACCESS);
  if (row.ownerId !== null && row.ownerId !== userId) {
    // Before the URL is handed out: no row, no file.
    await recordAudit(db, ctx, {
      action: "files.private.download",
      entityType: ENTRY,
      entityId: entryId,
      before: null,
      after: { ownerId: row.ownerId },
    });
  }
  return link;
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
    need(r, "delete");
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

/**
 * Rights go only to people who may use Shared Files (a grant to anyone else
 * would wake up silently if they got the permission later).
 */
async function assertGrantee(tx: DbExecutor, ctx: ActorContext, userId: string): Promise<void> {
  // A files.manage holder without files.shared cannot list holders; the
  // grant still needs files.shared to take effect (engine/access.ts).
  if (!can(ctx, "files.shared")) return;
  const holders = await listPermissionHolders(tx, ctx, { permission: "files.shared" });
  if (!holders.includes(userId)) {
    throw new Conflict("not_files_user");
  }
}

/**
 * A shared top folder keeps at least one manager, unless a files.manage
 * holder (the Global Admin) makes the change: they can manage it anyway.
 */
function keepAManager(
  ctx: ActorContext,
  grants: { userId: string; level: Level }[],
  userId: string,
  next: Level | null,
): void {
  if (can(ctx, "files.manage")) return;
  const managers = grants.filter((g) =>
    g.userId === userId ? next === "manage" : g.level === "manage",
  );
  if (managers.length === 0) throw new Conflict("last_manager");
}

export const setRightSchema = z.object({
  folderId: z.uuid(),
  userId: z.uuid(),
  level: z.enum(LEVELS),
});

/** Gives a user a level on a shared top folder and everything in it. */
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
    await assertGrantee(tx, ctx, data.userId);
    const grants = await q.lockGrants(tx, data.folderId);
    const before = grants.find((g) => g.userId === data.userId)?.level ?? null;
    keepAManager(ctx, grants, data.userId, data.level);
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
    const grants = await q.lockGrants(tx, data.folderId);
    const before = grants.find((g) => g.userId === data.userId)?.level ?? null;
    if (!before) throw new NotFound();
    keepAManager(ctx, grants, data.userId, null);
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
