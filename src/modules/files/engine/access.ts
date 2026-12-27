/**
 * Who may do what in Files (M9, ADR-070). Pure: no I/O.
 *
 * - Private storage belongs to its owner (with `files.private`). Colleagues
 *   don't see it; a `files.private.read_all` holder (the Global Admin alone by
 *   default) reads it and changes nothing (Max, 2026-12-27, ADR-111).
 * - A shared folder's rights are set on its top folder and hold for
 *   everything inside it: `read` lists and downloads, `write` also uploads,
 *   makes subfolders and renames, `delete` also moves files and subfolders to
 *   the bin (ADR-111), `manage` also changes the rights and the top folder.
 *   The creator gets `manage`. `files.manage` holders manage every shared
 *   folder (Max: "Global admin can edit any rules for any folders").
 */
export const SPACES = ["private", "shared"] as const;
export type Space = (typeof SPACES)[number];

export const LEVELS = ["read", "write", "delete", "manage"] as const;
export type Level = (typeof LEVELS)[number];

export interface FolderAccessInput {
  space: Space;
  /** Private storage's owner; null for shared folders. */
  ownerId: string | null;
  /** The viewer's grant on the shared top folder, if any. */
  grant: Level | null;
  viewer: {
    userId: string;
    canPrivate: boolean;
    canShared: boolean;
    canManage: boolean;
    canReadPrivate: boolean;
  };
}

export function effectiveLevel({ space, ownerId, grant, viewer }: FolderAccessInput): Level | null {
  if (space === "private") {
    if (viewer.canPrivate && ownerId === viewer.userId) return "manage";
    return viewer.canReadPrivate ? "read" : null;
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
