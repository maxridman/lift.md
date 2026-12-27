/**
 * Who may do what in Files (M9, ADR-070). Pure: no I/O.
 *
 * - Private storage belongs to its owner alone (with `files.private`); no one
 *   else sees it, the Global Admin included (Max, 2026-12-13).
 * - A shared folder's rights are set on its top folder and hold for
 *   everything inside it: `read` lists and downloads, `write` also uploads,
 *   makes subfolders, renames and deletes, `delete` for now does the same,
 *   `manage` also changes the rights. The next release takes deleting away
 *   from `write` (ADR-111); this one already reads `delete`, so it can run
 *   beside that release and be rolled back to.
 *   The creator gets `manage`. `files.manage` holders manage every shared
 *   folder (Max: "Global admin can edit any rules for any folders").
 */
export const SPACES = ["private", "shared"] as const;
export type Space = (typeof SPACES)[number];

export const LEVELS = ["read", "write", "delete", "manage"] as const;
export type Level = (typeof LEVELS)[number];

/** The levels a manager can give now; `delete` joins them in the next release (ADR-111). */
export const GRANTABLE_LEVELS = ["read", "write", "manage"] as const satisfies readonly Level[];

export interface FolderAccessInput {
  space: Space;
  /** Private storage's owner; null for shared folders. */
  ownerId: string | null;
  /** The viewer's grant on the shared top folder, if any. */
  grant: Level | null;
  viewer: { userId: string; canPrivate: boolean; canShared: boolean; canManage: boolean };
}

export function effectiveLevel({ space, ownerId, grant, viewer }: FolderAccessInput): Level | null {
  if (space === "private") {
    return viewer.canPrivate && ownerId === viewer.userId ? "manage" : null;
  }
  if (viewer.canManage) return "manage";
  if (!viewer.canShared) return null;
  return grant;
}

const RANK: Record<Level, number> = { read: 1, write: 2, delete: 3, manage: 4 };

/** Whether `level` is at least `needed`. */
export function allows(level: Level | null, needed: Level): boolean {
  return level !== null && RANK[level] >= RANK[needed];
}
