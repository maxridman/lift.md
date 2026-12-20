import type { PermissionCode } from "@/platform/actor";

/**
 * My Files and Shared Files are two tabs of one "Files" window (Max
 * 2026-12-20). Plain, so the menu landing, the page guard and the tabs agree.
 */
export const FILES_SPACES = [
  { space: "private", href: "/files/my", labelKey: "myFiles", permissions: ["files.private"] },
  {
    space: "shared",
    href: "/files/shared",
    labelKey: "sharedFiles",
    permissions: ["files.shared", "files.manage"],
  },
] as const satisfies readonly {
  space: string;
  href: string;
  labelKey: string;
  permissions: readonly PermissionCode[];
}[];

export type FilesSpace = (typeof FILES_SPACES)[number];

type Holds = (permission: PermissionCode) => boolean;

/** The tabs the user may open, My Files first. */
export function filesSpacesFor(holds: Holds): FilesSpace[] {
  return FILES_SPACES.filter((s) => s.permissions.some(holds));
}

/** Whether the user may open this space's page (else it answers 404). */
export function mayOpenSpace(holds: Holds, space: FilesSpace["space"]): boolean {
  return filesSpacesFor(holds).some((s) => s.space === space);
}
