import { PERMISSION_CODES, type PermissionCode } from "@/platform/actor";

import { isExplicitOnly } from "../catalog";

/** Order of permission groups on the user and role screens (by module). */
export const GROUP_ORDER = [
  "identity",
  "audit",
  "register",
  "companydir",
  "servicing",
  "billing",
  "bank",
  "currency",
  "admin",
  "projects",
  "procurement",
  "tenders",
  "sales",
  "reporting",
  "mail",
  "files",
  "printing",
  "tasks",
  "payroll",
  "telegram",
  "roster",
  "notifications",
  "backups",
  "help",
  "news",
  "suggestions",
  "assistant",
  "secretary",
] as const;

/**
 * Permissions a role can hold, grouped by module, groups in GROUP_ORDER, codes
 * in catalog order. Explicit-only permissions (ADR-061) are never in a role.
 */
export function permissionsByGroup(): { group: string; codes: PermissionCode[] }[] {
  const byGroup = new Map<string, PermissionCode[]>();
  for (const code of PERMISSION_CODES) {
    if (isExplicitOnly(code)) continue;
    const group = code.split(".")[0] ?? code;
    byGroup.set(group, [...(byGroup.get(group) ?? []), code]);
  }
  return GROUP_ORDER.filter((g) => byGroup.has(g)).map((g) => ({
    group: g,
    codes: byGroup.get(g) ?? [],
  }));
}

/** The i18n key of a permission's name under `permissions.*`. */
export const permissionKey = (code: string) => code.replaceAll(".", "_");
