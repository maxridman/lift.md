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
  /**
   * Other path prefixes that count as this item, for one link that stands for
   * several pages (Settings for every settings page, ADR-067 amended 2026-12-19).
   */
  matches?: readonly string[];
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
  /**
   * The first item is the section's own row: a link with a fold button beside
   * it, and the other items hang under it (Overview: Tasks, Mail, Files).
   * Being on that first page doesn't unfold the section.
   */
  lead?: boolean;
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

/**
 * The href of the item the pathname belongs to: its own href or one of its
 * `matches`, the longest match winning, so only one item is highlighted.
 */
export function activeItemHref(items: readonly NavItem[], pathname: string): string | undefined {
  let best: { href: string; length: number } | undefined;
  for (const item of items) {
    for (const path of [item.href, ...(item.matches ?? [])]) {
      if (isActiveHref(path, pathname) && (best === undefined || path.length > best.length))
        best = { href: item.href, length: path.length };
    }
  }
  return best?.href;
}

/** The id of the section holding the active item, if any. */
export function activeSectionId(
  groups: readonly NavGroup[],
  activeHref: string | undefined,
): string | undefined {
  if (activeHref === undefined) return undefined;
  return groups.find((g) => g.items.some((i) => i.href === activeHref))?.id;
}

/** A fold or unfold the user clicked, kept only while they stay on that page. */
export type NavToggle = { sectionId: string; open: boolean };

/**
 * The one foldable section that shows its items (Max, 2026-12-13: opening a
 * section closes the others). Max, 2026-12-14: sections start folded; only the
 * current page's own section opens, and a click on this page wins. Nothing is
 * remembered between pages, so the home page and Overview open no section.
 */
export function openSectionId(
  groups: readonly NavGroup[],
  state: { activeHref?: string; pathname?: string; toggle?: NavToggle },
): string | undefined {
  const foldable = groups.filter((g) => g.foldable !== false);
  if (state.toggle && foldable.some((g) => g.id === state.toggle?.sectionId))
    return state.toggle.open ? state.toggle.sectionId : undefined;
  if (state.activeHref !== undefined)
    return foldable.find((g) =>
      g.items.some((item, index) => item.href === state.activeHref && !(g.lead && index === 0)),
    )?.id;
  // A page with no menu item of its own (a contract under /register/contracts)
  // opens the one section whose pages share its first path segment.
  const segment = firstSegment(state.pathname);
  if (!segment) return undefined;
  const matching = foldable.filter((g) =>
    g.items.some((item, index) => !(g.lead && index === 0) && firstSegment(item.href) === segment),
  );
  return matching.length === 1 ? matching[0]?.id : undefined;
}

function firstSegment(path: string | undefined): string | undefined {
  return path?.split("/").find((part) => part !== "");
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
