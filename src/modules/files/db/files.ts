import { and, asc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";

import { type DbExecutor, likeEscape } from "@/platform/db/transaction";

import type { Level, Space } from "../engine/access";
import { entry, folder, folderAccess } from "./schema";

/**
 * Data access for Files (service/files.ts). Files tables only; the bytes
 * and their names are read through the documents module's API.
 */
export type FolderRow = typeof folder.$inferSelect;
export type EntryRow = typeof entry.$inferSelect;

/** Where something lives: the top of someone's My Files, or a folder. */
export interface Place {
  space: Space;
  ownerId: string | null;
  folderId: string | null;
}

export async function selectLiveFolder(db: DbExecutor, id: string): Promise<FolderRow | null> {
  const [row] = await db
    .select()
    .from(folder)
    .where(and(eq(folder.id, id), isNull(folder.deletedAt)));
  return row ?? null;
}

/** The folder and its ancestors, top first (for the breadcrumb). */
export async function selectPath(
  db: DbExecutor,
  id: string,
): Promise<{ id: string; name: string }[]> {
  const { rows } = await db.execute<{ id: string; name: string; depth: number }>(sql`
    WITH RECURSIVE up AS (
      SELECT id, name, parent_id, 0 AS depth FROM files.folder WHERE id = ${id}
      UNION ALL
      SELECT f.id, f.name, f.parent_id, up.depth + 1
        FROM files.folder f JOIN up ON f.id = up.parent_id
       WHERE up.depth < 50
    )
    SELECT id, name, depth FROM up ORDER BY depth DESC`);
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

export async function selectFolders(db: DbExecutor, p: Place): Promise<FolderRow[]> {
  return db
    .select()
    .from(folder)
    .where(
      and(
        eq(folder.space, p.space),
        p.ownerId === null ? isNull(folder.ownerId) : eq(folder.ownerId, p.ownerId),
        p.folderId === null ? isNull(folder.parentId) : eq(folder.parentId, p.folderId),
        isNull(folder.deletedAt),
      ),
    )
    .orderBy(asc(sql`lower(${folder.name})`));
}

/** Which of these folders hold live folders (the tree's arrows). */
export async function selectParents(db: DbExecutor, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ id: folder.parentId })
    .from(folder)
    .where(and(inArray(folder.parentId, ids), isNull(folder.deletedAt)));
  return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
}

/** Everyone who keeps something in My Files now; binned items don't count. */
export async function selectPrivateOwners(db: DbExecutor): Promise<string[]> {
  const { rows } = await db.execute<{ owner_id: string }>(sql`
    SELECT owner_id FROM files.folder WHERE space = 'private' AND deleted_at IS NULL
    UNION
    SELECT owner_id FROM files.entry WHERE space = 'private' AND deleted_at IS NULL`);
  return rows.map((r) => r.owner_id);
}

/** Whose items a search covers. */
export interface SearchScope {
  userId: string;
  ownFiles: boolean;
  shared: "granted" | "all" | "none";
}

/** Live shared top folders the search covers, as a subquery over root ids. */
const grantedRoots = (userId: string) =>
  sql`(SELECT folder_id FROM files.folder_access WHERE user_id = ${userId})`;

/** Live files in the scope. A binned folder bins its files too, so `entry` alone decides. */
export async function selectEntriesInScope(db: DbExecutor, scope: SearchScope) {
  return db
    .select({
      id: entry.id,
      fileId: entry.fileId,
      createdAt: entry.createdAt,
      space: entry.space,
      folderId: entry.folderId,
      folderName: folder.name,
    })
    .from(entry)
    .leftJoin(folder, eq(folder.id, entry.folderId))
    .where(
      and(
        isNull(entry.deletedAt),
        or(
          scope.ownFiles
            ? and(eq(entry.space, "private"), eq(entry.ownerId, scope.userId))
            : sql`false`,
          scope.shared === "all"
            ? eq(entry.space, "shared")
            : scope.shared === "granted"
              ? and(
                  eq(entry.space, "shared"),
                  sql`${folder.rootId} IN ${grantedRoots(scope.userId)}`,
                )
              : sql`false`,
        ),
      ),
    );
}

/** Live folders in the scope with `query` in the name, by name. */
export async function searchFolders(
  db: DbExecutor,
  scope: SearchScope,
  query: string,
  limit: number,
): Promise<FolderRow[]> {
  return db
    .select()
    .from(folder)
    .where(
      and(
        isNull(folder.deletedAt),
        ilike(folder.name, `%${likeEscape(query)}%`),
        or(
          scope.ownFiles
            ? and(eq(folder.space, "private"), eq(folder.ownerId, scope.userId))
            : sql`false`,
          scope.shared === "all"
            ? eq(folder.space, "shared")
            : scope.shared === "granted"
              ? and(
                  eq(folder.space, "shared"),
                  sql`${folder.rootId} IN ${grantedRoots(scope.userId)}`,
                )
              : sql`false`,
        ),
      ),
    )
    .orderBy(asc(sql`lower(${folder.name})`), asc(folder.id))
    .limit(limit);
}

export async function selectEntries(db: DbExecutor, p: Place): Promise<EntryRow[]> {
  return db
    .select()
    .from(entry)
    .where(
      and(
        eq(entry.space, p.space),
        p.ownerId === null ? isNull(entry.ownerId) : eq(entry.ownerId, p.ownerId),
        p.folderId === null ? isNull(entry.folderId) : eq(entry.folderId, p.folderId),
        isNull(entry.deletedAt),
      ),
    )
    .orderBy(asc(entry.createdAt));
}

/** Shared top folders with the user's grant; every one of them when `all`. */
export async function selectSharedTops(
  db: DbExecutor,
  userId: string,
  all: boolean,
): Promise<(FolderRow & { grant: Level | null })[]> {
  const rows = await db
    .select({ f: folder, grant: folderAccess.level })
    .from(folder)
    .leftJoin(
      folderAccess,
      and(eq(folderAccess.folderId, folder.id), eq(folderAccess.userId, userId)),
    )
    .where(
      and(
        eq(folder.space, "shared"),
        isNull(folder.parentId),
        isNull(folder.deletedAt),
        all ? undefined : sql`${folderAccess.level} IS NOT NULL`,
      ),
    )
    .orderBy(asc(sql`lower(${folder.name})`));
  return rows.map((r) => ({ ...r.f, grant: (r.grant as Level | null) ?? null }));
}

export async function selectGrant(
  db: DbExecutor,
  rootId: string,
  userId: string,
): Promise<Level | null> {
  const [row] = await db
    .select({ level: folderAccess.level })
    .from(folderAccess)
    .where(and(eq(folderAccess.folderId, rootId), eq(folderAccess.userId, userId)));
  return (row?.level as Level | undefined) ?? null;
}

export async function selectGrants(
  db: DbExecutor,
  rootId: string,
): Promise<{ userId: string; level: Level }[]> {
  const rows = await db
    .select({ userId: folderAccess.userId, level: folderAccess.level })
    .from(folderAccess)
    .where(eq(folderAccess.folderId, rootId));
  return rows.map((r) => ({ userId: r.userId, level: r.level as Level }));
}

export async function upsertGrant(
  db: DbExecutor,
  row: { folderId: string; userId: string; level: Level; grantedBy: string },
): Promise<void> {
  await db
    .insert(folderAccess)
    .values(row)
    .onConflictDoUpdate({
      target: [folderAccess.folderId, folderAccess.userId],
      set: { level: row.level, grantedBy: row.grantedBy, grantedAt: sql`now()` },
    });
}

export async function deleteGrant(
  db: DbExecutor,
  folderId: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .delete(folderAccess)
    .where(and(eq(folderAccess.folderId, folderId), eq(folderAccess.userId, userId)))
    .returning({ userId: folderAccess.userId });
  return rows.length > 0;
}

export async function insertFolder(db: DbExecutor, row: typeof folder.$inferInsert): Promise<void> {
  await db.insert(folder).values(row);
}

export async function renameFolder(db: DbExecutor, id: string, name: string): Promise<boolean> {
  const rows = await db
    .update(folder)
    .set({ name })
    .where(and(eq(folder.id, id), isNull(folder.deletedAt)))
    .returning({ id: folder.id });
  return rows.length > 0;
}

/** Moves a folder, everything under it and their files to the bin, with one timestamp. */
export async function binFolder(db: DbExecutor, id: string, by: string, at: Date): Promise<number> {
  const { rows } = await db.execute<{ id: string }>(sql`
    WITH RECURSIVE down AS (
      SELECT id FROM files.folder WHERE id = ${id} AND deleted_at IS NULL
      UNION ALL
      SELECT f.id FROM files.folder f JOIN down ON f.parent_id = down.id
       WHERE f.deleted_at IS NULL
    ), folders AS (
      UPDATE files.folder SET deleted_at = ${at}, deleted_by = ${by}
       WHERE id IN (SELECT id FROM down) RETURNING id
    ), entries AS (
      UPDATE files.entry SET deleted_at = ${at}, deleted_by = ${by}
       WHERE folder_id IN (SELECT id FROM down) AND deleted_at IS NULL RETURNING id
    )
    SELECT id FROM folders`);
  return rows.length;
}

export async function insertEntries(
  db: DbExecutor,
  rows: (typeof entry.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await db.insert(entry).values(rows);
}

export async function selectLiveEntry(db: DbExecutor, id: string): Promise<EntryRow | null> {
  const [row] = await db
    .select()
    .from(entry)
    .where(and(eq(entry.id, id), isNull(entry.deletedAt)));
  return row ?? null;
}

export async function binEntry(db: DbExecutor, id: string, by: string, at: Date): Promise<boolean> {
  const rows = await db
    .update(entry)
    .set({ deletedAt: at, deletedBy: by })
    .where(and(eq(entry.id, id), isNull(entry.deletedAt)))
    .returning({ id: entry.id });
  return rows.length > 0;
}

/** Which of these documents files have an entry, in a folder or in the bin (a file is added once). */
export async function selectFilesWithEntries(db: DbExecutor, fileIds: string[]): Promise<string[]> {
  if (fileIds.length === 0) return [];
  const rows = await db
    .select({ fileId: entry.fileId })
    .from(entry)
    .where(inArray(entry.fileId, fileIds));
  return rows.map((r) => r.fileId);
}

/**
 * Locks a live folder against binning while something is put into it
 * (FOR SHARE conflicts with the bin's UPDATE). False when it is gone.
 */
export async function lockLiveFolder(db: DbExecutor, id: string): Promise<boolean> {
  const { rows } = await db.execute<{ id: string }>(sql`
    SELECT id FROM files.folder WHERE id = ${id} AND deleted_at IS NULL FOR SHARE`);
  return rows.length > 0;
}

/**
 * Locks a folder and its live subfolders before binning them, in its own
 * statement: a create that locked one of them first has committed by the
 * time this returns, so the bin's next statement sees what it added. NO KEY:
 * a restore's foreign keys must not wait for this lock while this waits for it.
 */
export async function lockTree(db: DbExecutor, id: string): Promise<void> {
  await db.execute(sql`
    WITH RECURSIVE down AS (
      SELECT id FROM files.folder WHERE id = ${id} AND deleted_at IS NULL
      UNION ALL
      SELECT f.id FROM files.folder f JOIN down ON f.parent_id = down.id
       WHERE f.deleted_at IS NULL
    )
    SELECT f.id FROM files.folder f WHERE f.id IN (SELECT id FROM down) FOR NO KEY UPDATE`);
}

/** Locks the rights of a top folder for a change, and returns them. */
export async function lockGrants(
  db: DbExecutor,
  folderId: string,
): Promise<{ userId: string; level: Level }[]> {
  const { rows } = await db.execute<{ user_id: string; level: Level }>(sql`
    SELECT user_id, level FROM files.folder_access WHERE folder_id = ${folderId}
     ORDER BY user_id FOR UPDATE`);
  return rows.map((r) => ({ userId: r.user_id, level: r.level }));
}
