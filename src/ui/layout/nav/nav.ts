import type { ComponentType } from "react";

import type { PermissionCode } from "@/platform/actor";

export type NavItem = {
  id: string;
  /** Already translated. */
  label: string;
  href: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** Shown only to users holding it (any of a list); cosmetic, the server authorizes again. */
  permission?: PermissionCode | readonly PermissionCode[];
  badge?: string;
  /** Hidden from users holding this permission (e.g. Home for those who land on the overview). */
  hiddenWith?: PermissionCode;
  /** Already translated; consecutive items with the same subgroup share a small heading. */
  subgroup?: string;
};

export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
  /** Shown before the section label. */
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /**
   * Defaults to true. A section that can't fold is always open and shows its
   * items as top-level links with no heading (e.g. Overview).
   */
  foldable?: boolean;
};

export type PermissionCheck = (permission: PermissionCode) => boolean;

export function filterNav(groups: readonly NavGroup[], allowed: PermissionCheck): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.hiddenWith && allowed(item.hiddenWith)) return false;
        if (!item.permission) return true;
        const any = typeof item.permission === "string" ? [item.permission] : item.permission;
        return any.some((p) => allowed(p));
      }),
    }))
    .filter((group) => group.items.length > 0);
}

export type FlatNavItem = NavItem & { group: string };

export function flattenNav(groups: readonly NavGroup[]): FlatNavItem[] {
  return groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label })));
}

/** `/` matches only itself; other hrefs match their own path and sub-paths. */
export function isActiveHref(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The most specific href that matches the pathname, so only one item is highlighted. */
export function activeNavHref(hrefs: readonly string[], pathname: string): string | undefined {
  let best: string | undefined;
  for (const href of hrefs) {
    if (isActiveHref(href, pathname) && (best === undefined || href.length > best.length))
      best = href;
  }
  return best;
}

/** The id of the section holding the active item, if any. */
export function activeSectionId(
  groups: readonly NavGroup[],
  activeHref: string | undefined,
): string | undefined {
  if (activeHref === undefined) return undefined;
  return groups.find((g) => g.items.some((i) => i.href === activeHref))?.id;
}

/**
 * Whether a section shows its items. What the user chose wins; otherwise the
 * role's own sections and the section of the current page start open.
 */
export function isSectionOpen(
  group: NavGroup,
  state: {
    stored?: Readonly<Record<string, boolean>>;
    defaults: readonly string[];
    activeSection?: string;
  },
): boolean {
  if (group.foldable === false) return true;
  const chosen = state.stored?.[group.id];
  if (chosen !== undefined) return chosen;
  return state.defaults.includes(group.id) || state.activeSection === group.id;
}

export type NavRun = { subgroup?: string; items: NavItem[] };

/** Splits a section's items into runs that share a subgroup heading, keeping the order. */
export function subgroupRuns(items: readonly NavItem[]): NavRun[] {
  const runs: NavRun[] = [];
  for (const item of items) {
    const last = runs.at(-1);
    if (last && last.subgroup === item.subgroup) last.items.push(item);
    else runs.push({ subgroup: item.subgroup, items: [item] });
  }
  return runs;
}
