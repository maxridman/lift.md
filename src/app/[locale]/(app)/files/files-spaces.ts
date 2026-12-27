import type { PermissionCode } from "@/platform/actor";

/**
 * My Files and Shared Files are two sections of one "Files" window (Max
 * 2026-12-20; in its folder tree since ADR-111). Plain, so the menu landing
 * and the page guard agree.
 */
export const FILES_SPACES = [
  {
    space: "private",
    href: "/files/my",
    permissions: ["files.private", "files.private.read_all"],
  },
  {
    space: "shared",
    href: "/files/shared",
    permissions: ["files.shared", "files.manage"],
  },
] as const satisfies readonly {
  space: string;
  href: string;
  permissions: readonly PermissionCode[];
}[];

export type FilesSpace = (typeof FILES_SPACES)[number];

type Holds = (permission: PermissionCode) => boolean;

/** The sections the user may open, My Files first. */
export function filesSpacesFor(holds: Holds): FilesSpace[] {
  return FILES_SPACES.filter((s) => s.permissions.some(holds));
}

/** Whether the user may open this space's page (else it answers 404). */
export function mayOpenSpace(holds: Holds, space: FilesSpace["space"]): boolean {
  return filesSpacesFor(holds).some((s) => s.space === space);
}

/** Whether the user has My Links: they make links, or manage every shared folder (ADR-111). */
export function mayOpenLinks(holds: Holds): boolean {
  return (["files.link.create", "files.manage"] as const).some(holds);
}

/** Whether the user has a bin: they can delete in a space, not only read (ADR-111). */
export function mayOpenBin(holds: Holds): boolean {
  return (["files.private", "files.shared", "files.manage"] as const).some(holds);
}
