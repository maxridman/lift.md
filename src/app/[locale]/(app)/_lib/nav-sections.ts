import type { BuiltinRole } from "@/platform/actor";

/** Navigation section ids, in menu order. */
export const NAV_SECTIONS = [
  "overview",
  "register",
  "servicing",
  "finance",
  "sales",
  "projects",
  "admin",
] as const;
export type NavSectionId = (typeof NAV_SECTIONS)[number];

/** Each built-in role's own department; its section starts open. */
const DEPARTMENT_SECTION: Record<BuiltinRole, NavSectionId | null> = {
  global_admin: null,
  management: null,
  admin: "admin",
  accounting: "finance",
  servicing: "servicing",
  technician: "servicing",
  projects: "projects",
  installation: "projects",
  procurement: "projects",
  sales: "sales",
  legal: "sales",
};

/**
 * Sections open until the user folds them. Overview never folds; roles without
 * a department (and custom roles) start with only the current page's section open.
 */
export function defaultNavSections(role: string): NavSectionId[] {
  if (!Object.hasOwn(DEPARTMENT_SECTION, role)) return [];
  const section = DEPARTMENT_SECTION[role as BuiltinRole];
  return section ? [section] : [];
}
