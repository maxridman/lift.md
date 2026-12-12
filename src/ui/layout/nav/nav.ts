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
};

export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

export type PermissionCheck = (permission: PermissionCode) => boolean;

export function filterNav(groups: readonly NavGroup[], allowed: PermissionCheck): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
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
