"use client";
/*
 * Adapted from TailAdmin free v2.5.2 (MIT) layout/app-layout/sidebar.
 * Docked at xl and up (expanded or collapsed to icons), overlay drawer below xl.
 */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useTranslations } from "next-intl";
import { BrandLogo, brand } from "../brand";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "../lib/cn";
import { IconButton } from "../primitives/button";
import { Tooltip } from "../primitives/tooltip";
import {
  activeNavHref,
  activeSectionId,
  isSectionOpen,
  subgroupRuns,
  type NavGroup,
  type NavItem,
} from "./nav/nav";
import { useShell } from "./shell-context";

interface SidebarNavProps {
  groups: readonly NavGroup[];
  /** Sections open until the user folds them (their department's). */
  defaultOpenSections?: readonly string[];
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

function NavLink({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Glyph = item.icon;
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        "group flex h-control-md items-center gap-3 rounded-md px-3 text-nav text-text-muted outline-none",
        "transition-colors duration-(--duration-fast) hover:bg-surface-hover hover:text-text max-xl:h-touch",
        // Solid blue with white label and icon (ADR-050).
        active &&
          "bg-primary-solid font-semibold text-on-primary hover:bg-primary-solid hover:text-on-primary",
        collapsed && "justify-center px-0",
      )}
    >
      <Glyph aria-hidden className="size-4.5 shrink-0" />
      {collapsed ? null : <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      {!collapsed && item.badge ? (
        <span className="rounded-full bg-surface-muted px-1.5 text-secondary text-text-muted numeric">
          {item.badge}
        </span>
      ) : null}
    </Link>
  );
  return (
    <li>
      {collapsed ? (
        <Tooltip content={item.label} side="right">
          {link}
        </Tooltip>
      ) : (
        link
      )}
    </li>
  );
}

function NavList({
  groups,
  collapsed,
  defaultOpenSections,
  idPrefix,
  onNavigate,
}: {
  groups: readonly NavGroup[];
  collapsed: boolean;
  defaultOpenSections: readonly string[];
  /** Keeps aria-controls ids unique between the docked and the drawer menu. */
  idPrefix: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { prefs, setNavSectionOpen } = useShell();
  const current = activeNavHref(
    groups.flatMap((g) => g.items.map((i) => i.href)),
    pathname,
  );
  const activeSection = activeSectionId(groups, current);

  // Docked to icons: every item stays reachable, sections only draw a divider.
  if (collapsed) {
    return (
      <div className="flex flex-col gap-5">
        {groups.map((group) => (
          <div key={group.id} className="flex flex-col gap-0.5">
            <div aria-hidden="true" className="mx-3 mb-1 h-px bg-border first:hidden" />
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.id}
                  item={item}
                  active={item.href === current}
                  collapsed
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => {
        const foldable = group.foldable !== false;
        const open = isSectionOpen(group, {
          stored: prefs.navSections,
          defaults: defaultOpenSections,
          activeSection,
        });
        const listId = `${idPrefix}-nav-${group.id}`;
        const holdsActive = group.id === activeSection;
        return (
          <div key={group.id} data-section={group.id} className="flex flex-col gap-0.5">
            {foldable ? (
              <button
                type="button"
                id={`${listId}-label`}
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => setNavSectionOpen(group.id, !open)}
                className={cn(
                  "flex h-control-sm items-center gap-2 rounded-md px-3 text-start text-secondary font-medium tracking-wide uppercase",
                  "text-text-subtle transition-colors duration-(--duration-fast) hover:bg-surface-hover hover:text-text",
                  "max-xl:h-touch",
                  !open && holdsActive && "text-text",
                )}
              >
                {group.icon ? <group.icon aria-hidden className="size-4 shrink-0" /> : null}
                <span className="min-w-0 flex-1 truncate">{group.label}</span>
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0 transition-transform duration-(--duration-fast)",
                    !open && "-rotate-90",
                  )}
                />
              </button>
            ) : (
              <p className="flex items-center gap-2 px-3 pb-1 text-secondary font-medium tracking-wide text-text-subtle uppercase">
                {group.icon ? <group.icon aria-hidden className="size-4 shrink-0" /> : null}
                <span className="min-w-0 truncate">{group.label}</span>
              </p>
            )}
            <div
              id={listId}
              role="group"
              aria-labelledby={foldable ? `${listId}-label` : undefined}
              aria-label={foldable ? undefined : group.label}
              hidden={!open}
              className="flex flex-col gap-0.5"
            >
              {subgroupRuns(group.items).map((run, index) => (
                <div key={run.subgroup ?? `run-${index}`} className="flex flex-col gap-0.5">
                  {run.subgroup ? (
                    <p className="px-3 pt-2 pb-0.5 text-secondary text-text-subtle">
                      {run.subgroup}
                    </p>
                  ) : null}
                  <ul className="flex flex-col gap-0.5">
                    {run.items.map((item) => (
                      <NavLink
                        key={item.id}
                        item={item}
                        active={item.href === current}
                        collapsed={false}
                        onNavigate={onNavigate}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SidebarNav({
  groups,
  defaultOpenSections = [],
  collapsed,
  onCollapsedChange,
  mobileOpen,
  onMobileOpenChange,
}: SidebarNavProps) {
  const t = useTranslations("shell");
  return (
    <>
      <aside
        data-slot="sidebar"
        data-collapsed={collapsed || undefined}
        className={cn(
          // Dark chrome in both themes: the `dark` scope swaps every token below it.
          "dark sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-border bg-chrome-sidebar xl:flex",
          "transition-[width] duration-(--duration-base)",
          collapsed ? "w-sidebar-collapsed" : "w-sidebar",
        )}
      >
        <div
          className={cn(
            "flex h-topbar shrink-0 items-center px-4",
            collapsed ? "justify-center" : "justify-between",
          )}
        >
          <Link href="/" aria-label={`${brand.appName}, ${t("home")}`} className="rounded-md">
            <BrandLogo variant={collapsed ? "mark" : "full"} />
          </Link>
        </div>
        <nav aria-label={t("mainNav")} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <NavList
            groups={groups}
            collapsed={collapsed}
            defaultOpenSections={defaultOpenSections}
            idPrefix="docked"
          />
        </nav>
        <div
          className={cn(
            "flex shrink-0 border-t border-border p-3",
            collapsed ? "justify-center" : "justify-end",
          )}
        >
          <IconButton
            label={collapsed ? t("expandSidebar") : t("collapseSidebar")}
            aria-expanded={!collapsed}
            onClick={() => onCollapsedChange(!collapsed)}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </IconButton>
        </div>
      </aside>

      <DialogPrimitive.Root open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-overlay data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0 xl:hidden" />
          <DialogPrimitive.Popup
            data-slot="sidebar-overlay"
            className="dark fixed inset-y-0 start-0 z-50 flex w-sidebar max-w-full flex-col bg-chrome-sidebar shadow-overlay outline-none data-closed:animate-out data-closed:slide-out-to-left data-open:animate-in data-open:slide-in-from-left xl:hidden"
          >
            <DialogPrimitive.Title className="sr-only">{t("mainNav")}</DialogPrimitive.Title>
            <div className="flex h-topbar shrink-0 items-center px-4">
              <BrandLogo />
            </div>
            <nav aria-label={t("mainNav")} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
              <NavList
                groups={groups}
                collapsed={false}
                defaultOpenSections={defaultOpenSections}
                idPrefix="drawer"
                onNavigate={() => onMobileOpenChange(false)}
              />
            </nav>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
