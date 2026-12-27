import { and, desc, eq, gt, inArray, lte, or, type SQL, sql } from "drizzle-orm";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";

import type { DbExecutor } from "@/platform/db/transaction";

import type { EntryRow, FolderRow } from "./files";
import { entry, folder } from "./schema";

/**
 * Data access for the bin of Files (service/bin.ts). A folder and all that
 * was in it carry one `deleted_at` (`binFolder`), so an item stands on its own
 * in the bin when its folder is not there with the same time.
 */
export interface BinScope {
  userId: string;
  ownFiles: boolean;
  shared: "granted" | "all" | "none";
}

export interface BinnedRow {
  id: string;
  space: string;
  name: string | null;
  fileId: string | null;
  from: string | null;
  deletedAt: Date;
  deletedBy: string;
  /** Its shared top folder is binned too, so there is no living folder to go back to. */
  rootGone: boolean;
}

const parent = alias(folder, "parent");
const root = alias(folder, "root");

const rootsWith = (userId: string, levels: string[]) =>
  sql`(SELECT folder_id FROM files.folder_access WHERE user_id = ${userId}
       AND level IN (${sql.join(
         levels.map((l) => sql`${l}`),
         sql`, `,
       )}))`;

function inScope(scope: BinScope, own: SQL, shared: SQL, granted: SQL): SQL {
  const parts = [
    ...(scope.ownFiles ? [own] : []),
    ...(scope.shared === "all" ? [shared] : []),
    ...(scope.shared === "granted" ? [sql`(${shared} AND ${granted})`] : []),
  ];
  return parts.length > 0 ? or(...parts)! : sql`false`;
}

/** Binned folders after `since` that stand on their own, newest first. */
export async function selectBinnedFolders(
  db: DbExecutor,
  scope: BinScope,
  since: Date,
  limit: number,
): Promise<BinnedRow[]> {
  const rows = await db
    .select({ f: folder, from: parent.name, rootDeletedAt: root.deletedAt })
    .from(folder)
    .leftJoin(parent, eq(parent.id, folder.parentId))
    .leftJoin(root, eq(root.id, folder.rootId))
    .where(
      and(
        gt(folder.deletedAt, since),
        sql`${parent.deletedAt} IS DISTINCT FROM ${folder.deletedAt}`,
        inScope(
          scope,
          sql`(${folder.space} = 'private' AND ${folder.ownerId} = ${scope.userId})`,
          sql`${folder.space} = 'shared'`,
          // The top folder, and what was in one that is gone, need its manager.
          sql`(${folder.rootId} IN ${rootsWith(scope.userId, ["manage"])}
               OR (${root.deletedAt} IS NULL
                   AND ${folder.rootId} IN ${rootsWith(scope.userId, ["delete"])}))`,
        ),
      ),
    )
    .orderBy(desc(folder.deletedAt), folder.id)
    .limit(limit);
  return rows.map(({ f, from, rootDeletedAt }) => ({
    id: f.id,
    space: f.space,
    name: f.name,
    fileId: null,
    from,
    deletedAt: f.deletedAt!,
    deletedBy: f.deletedBy!,
    rootGone: f.rootId !== null && f.rootId !== f.id && rootDeletedAt !== null,
  }));
}

/** Binned files after `since` that were not binned with their folder, newest first. */
export async function selectBinnedEntries(
  db: DbExecutor,
  scope: BinScope,
  since: Date,
  limit: number,
): Promise<BinnedRow[]> {
  const rows = await db
    .select({ e: entry, from: folder.name, rootDeletedAt: root.deletedAt })
    .from(entry)
    .leftJoin(folder, eq(folder.id, entry.folderId))
    .leftJoin(root, eq(root.id, folder.rootId))
    .where(
      and(
        gt(entry.deletedAt, since),
        sql`${folder.deletedAt} IS DISTINCT FROM ${entry.deletedAt}`,
        inScope(
          scope,
          sql`(${entry.space} = 'private' AND ${entry.ownerId} = ${scope.userId})`,
          sql`${entry.space} = 'shared'`,
          sql`(${folder.rootId} IN ${rootsWith(scope.userId, ["manage"])}
               OR (${root.deletedAt} IS NULL
                   AND ${folder.rootId} IN ${rootsWith(scope.userId, ["delete"])}))`,
        ),
      ),
    )
    .orderBy(desc(entry.deletedAt), entry.id)
    .limit(limit);
  return rows.map(({ e, from, rootDeletedAt }) => ({
    id: e.id,
    space: e.space,
    name: null,
    fileId: e.fileId,
    from,
    deletedAt: e.deletedAt!,
    deletedBy: e.deletedBy!,
    rootGone: rootDeletedAt !== null,
  }));
}

/**
 * Not binned together with the folder it is in: such an item comes back only
 * with that folder, whose own right decides (a top folder needs `manage`).
 */
const notTogether = (folderId: AnyPgColumn, deletedAt: AnyPgColumn) =>
  sql`NOT EXISTS (SELECT 1 FROM files.folder over_it
       WHERE over_it.id = ${folderId} AND over_it.deleted_at = ${deletedAt})`;

/** Locks a folder binned after `since`, unless it was binned as part of the one above it. */
export async function lockBinnedFolder(
  db: DbExecutor,
  id: string,
  since: Date,
): Promise<FolderRow | null> {
  const [row] = await db
    .select()
    .from(folder)
    .where(
      and(
        eq(folder.id, id),
        gt(folder.deletedAt, since),
        notTogether(folder.parentId, folder.deletedAt),
      ),
    )
    .for("update");
  return row ?? null;
}

/** Locks a file binned after `since`, unless it was binned as part of its folder. */
export async function lockBinnedEntry(
  db: DbExecutor,
  id: string,
  since: Date,
): Promise<EntryRow | null> {
  const [row] = await db
    .select()
    .from(entry)
    .where(
      and(
        eq(entry.id, id),
        gt(entry.deletedAt, since),
        notTogether(entry.folderId, entry.deletedAt),
      ),
    )
    .for("update");
  return row ?? null;
}

/** The shared top folder over a folder, and whether it lives. */
export async function selectRoot(
  db: DbExecutor,
  folderId: string,
): Promise<{ id: string; lives: boolean } | null> {
  const [row] = await db
    .select({ id: root.id, deletedAt: root.deletedAt })
    .from(folder)
    .innerJoin(root, eq(root.id, folder.rootId))
    .where(eq(folder.id, folderId));
  return row ? { id: row.id, lives: row.deletedAt === null } : null;
}

/** The folder itself if it lives, else its nearest living ancestor. */
export async function selectNearestLiving(
  db: DbExecutor,
  id: string,
): Promise<{ id: string; rootId: string | null } | null> {
  const { rows } = await db.execute<{ id: string; root_id: string | null }>(sql`
    WITH RECURSIVE up AS (
      SELECT id, parent_id, root_id, deleted_at, 0 AS depth FROM files.folder WHERE id = ${id}
      UNION ALL
      SELECT f.id, f.parent_id, f.root_id, f.deleted_at, up.depth + 1
        FROM files.folder f JOIN up ON f.id = up.parent_id
       WHERE up.depth < 50
    )
    SELECT id, root_id FROM up WHERE deleted_at IS NULL ORDER BY depth LIMIT 1`);
  return rows[0] ? { id: rows[0].id, rootId: rows[0].root_id } : null;
}

/** How many levels a folder and what is under it take, binned ones included. */
export async function selectHeight(db: DbExecutor, id: string): Promise<number> {
  const { rows } = await db.execute<{ height: number }>(sql`
    WITH RECURSIVE down AS (
      SELECT id, 1 AS depth FROM files.folder WHERE id = ${id}
      UNION ALL
      SELECT f.id, down.depth + 1 FROM files.folder f JOIN down ON f.parent_id = down.id
       WHERE down.depth < 50
    )
    SELECT max(depth)::int AS height FROM down`);
  return rows[0]?.height ?? 1;
}

/** Whether a living folder in the same place (`folder_live_name_uq`) has this name. */
export async function nameTaken(
  db: DbExecutor,
  row: Pick<FolderRow, "space" | "ownerId" | "createdBy">,
  parentId: string | null,
  name: string,
): Promise<boolean> {
  const { rows } = await db.execute<{ id: string }>(sql`
    SELECT id FROM files.folder
     WHERE deleted_at IS NULL AND space = ${row.space} AND lower(name) = lower(${name})
       AND parent_id IS NOT DISTINCT FROM ${parentId}::uuid
       AND owner_id IS NOT DISTINCT FROM ${row.ownerId}::uuid
       AND (space = 'private' OR parent_id IS NOT NULL OR created_by = ${row.createdBy})
     LIMIT 1`);
  return rows.length > 0;
}

/**
 * Brings a folder back into a place, with the subfolders and files binned at
 * the same moment. Everything under the folder follows its new top folder, what stays binned included.
 */
export async function unbinFolder(
  db: DbExecutor,
  row: FolderRow,
  to: { parentId: string | null; rootId: string | null; name: string },
): Promise<{ folders: number; entries: number }> {
  if (to.rootId !== row.rootId) {
    await db.execute(sql`
      WITH RECURSIVE down AS (
        SELECT id FROM files.folder WHERE id = ${row.id}
        UNION ALL
        SELECT f.id FROM files.folder f JOIN down ON f.parent_id = down.id
      )
      UPDATE files.folder SET root_id = ${to.rootId} WHERE id IN (SELECT id FROM down)`);
  }
  await db
    .update(folder)
    .set({ parentId: to.parentId, name: to.name })
    .where(eq(folder.id, row.id));
  const { rows } = await db.execute<{ folders: number; entries: number }>(sql`
    WITH RECURSIVE down AS (
      SELECT id, deleted_at FROM files.folder WHERE id = ${row.id}
      UNION ALL
      SELECT f.id, f.deleted_at FROM files.folder f JOIN down ON f.parent_id = down.id
       WHERE f.deleted_at = down.deleted_at
    ), folders AS (
      UPDATE files.folder SET deleted_at = NULL, deleted_by = NULL
       WHERE id IN (SELECT id FROM down) RETURNING id
    ), entries AS (
      UPDATE files.entry SET deleted_at = NULL, deleted_by = NULL
       WHERE id IN (
         SELECT e.id FROM files.entry e
           JOIN down ON e.folder_id = down.id AND e.deleted_at = down.deleted_at
       ) RETURNING id
    )
    SELECT (SELECT count(*)::int FROM folders) AS folders,
           (SELECT count(*)::int FROM entries) AS entries`);
  return { folders: rows[0]!.folders, entries: rows[0]!.entries };
}

export async function unbinEntry(
  db: DbExecutor,
  id: string,
  folderId: string | null,
): Promise<void> {
  await db
    .update(entry)
    .set({ folderId, deletedAt: null, deletedBy: null })
    .where(eq(entry.id, id));
}

/** What was binned at or before `cutoff`. */
export async function countExpired(
  db: DbExecutor,
  cutoff: Date,
): Promise<{ entries: number; folders: number }> {
  const [entries, folders] = await Promise.all([
    db.$count(entry, lte(entry.deletedAt, cutoff)),
    db.$count(folder, lte(folder.deletedAt, cutoff)),
  ]);
  return { entries, folders };
}

/** Deletes up to `limit` files binned at or before `cutoff`. */
export async function deleteExpiredEntries(
  db: DbExecutor,
  cutoff: Date,
  limit: number,
): Promise<{ id: string; fileId: string }[]> {
  const doomed = await db
    .select({ id: entry.id })
    .from(entry)
    .where(lte(entry.deletedAt, cutoff))
    .orderBy(entry.deletedAt)
    .limit(limit)
    .for("update", { skipLocked: true });
  if (doomed.length === 0) return [];
  return db
    .delete(entry)
    .where(
      inArray(
        entry.id,
        doomed.map((d) => d.id),
      ),
    )
    .returning({ id: entry.id, fileId: entry.fileId });
}

/**
 * Deletes the folders binned at or before `cutoff`. Deleting one cascades to
 * all under it, so a folder over anything that is not expired is kept.
 */
export async function deleteExpiredFolders(db: DbExecutor, cutoff: Date): Promise<string[]> {
  const { rows: doomed } = await db.execute<{ id: string }>(sql`
    WITH RECURSIVE keep AS (
      SELECT id FROM (
        SELECT folder_id AS id FROM files.entry WHERE folder_id IS NOT NULL
        UNION
        SELECT parent_id FROM files.folder
         WHERE parent_id IS NOT NULL AND (deleted_at IS NULL OR deleted_at > ${cutoff})
        UNION
        SELECT root_id FROM files.folder
         WHERE root_id IS NOT NULL AND (deleted_at IS NULL OR deleted_at > ${cutoff})
      ) needed
      UNION
      SELECT f.parent_id FROM files.folder f JOIN keep ON f.id = keep.id
       WHERE f.parent_id IS NOT NULL
    )
    SELECT f.id FROM files.folder f
     WHERE f.deleted_at <= ${cutoff} AND f.id NOT IN (SELECT id FROM keep)
     FOR UPDATE OF f`);
  if (doomed.length === 0) return [];
  const rows = await db
    .delete(folder)
    .where(
      inArray(
        folder.id,
        doomed.map((r) => r.id),
      ),
    )
    .returning({ id: folder.id });
  return rows.map((r) => r.id);
}
