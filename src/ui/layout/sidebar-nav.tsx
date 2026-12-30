"use client";
/*
 * Adapted from TailAdmin free v2.5.2 (MIT) layout/app-layout/sidebar.
 * Docked at xl and up (expanded or collapsed to icons), overlay drawer below xl.
 */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ChevronDown, LayoutGrid, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useState } from "react";
import { BrandLogo, brand } from "../brand";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "../lib/cn";
import { IconButton } from "../primitives/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../primitives/dropdown-menu";
import { Spinner } from "../primitives/spinner";
import { Tooltip } from "../primitives/tooltip";
import {
  activeItemHref,
  activeSectionId,
  openSectionId,
  subgroupRuns,
  type NavGroup,
  type NavItem,
  type NavToggle,
} from "./nav/nav";
import { reached, usePendingNavigation } from "./navigation-progress";

interface SidebarNavProps {
  groups: readonly NavGroup[];
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

const navRowCls = cn(
  "group flex h-control-md items-center gap-3 rounded-md px-3 text-nav text-text-muted outline-none",
  "transition-colors duration-(--duration-fast) hover:bg-surface-hover hover:text-text max-xl:h-touch",
);
// Solid blue with white label and icon (ADR-050).
const navActiveCls =
  "bg-primary-solid font-semibold text-on-primary hover:bg-primary-solid hover:text-on-primary";

function NavLink({
  item,
  active,
  opening,
  collapsed,
  nested = false,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  /** Its page is loading: a spinner says the click was heard. */
  opening: boolean;
  collapsed: boolean;
  /** A page inside a section: a compact row on the section's line. */
  nested?: boolean;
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
        navRowCls,
        active && navActiveCls,
        collapsed && "justify-center px-0",
        nested && "h-control-sm px-2.5",
      )}
    >
      {collapsed && opening ? (
        <Spinner className="size-4.5 shrink-0" />
      ) : (
        <Glyph aria-hidden className={cn("shrink-0", nested ? "size-4" : "size-4.5")} />
      )}
      {collapsed ? null : <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      {!collapsed && item.badge ? (
        <span className="rounded-full bg-surface-muted px-1.5 text-secondary text-text-muted numeric">
          {item.badge}
        </span>
      ) : null}
      {!collapsed && opening ? <Spinner className="shrink-0" /> : null}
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

/**
 * Docked to icons, a foldable section is one icon; its items open beside it on
 * hover, click or Enter, with the same subgroup headings as the full menu.
 */
function SectionFlyout({
  group,
  current,
  opening,
  holdsActive,
}: {
  group: NavGroup;
  current: string | undefined;
  /** One of its pages is loading. */
  opening: boolean;
  holdsActive: boolean;
}) {
  const Glyph = (group.lead ? group.items[0]?.icon : group.icon) ?? LayoutGrid;
  const runs = subgroupRuns(group.items);
  return (
    <li data-section={group.id}>
      {/* Not modal: moving to the next section icon or the page just works. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          openOnHover
          delay={80}
          closeDelay={120}
          aria-label={group.label}
          data-active={holdsActive || undefined}
          className={cn(
            navRowCls,
            "w-full justify-center px-0 data-popup-open:bg-surface-hover data-popup-open:text-text",
            holdsActive && navActiveCls,
          )}
        >
          {opening ? (
            <Spinner className="size-4.5 shrink-0" />
          ) : (
            <Glyph aria-hidden className="size-4.5 shrink-0" />
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" sideOffset={10} className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="font-medium tracking-wide text-text-muted uppercase">
              {group.label}
            </DropdownMenuLabel>
            {runs.map((run, index) => (
              <DropdownMenuGroup key={run.subgroup ?? `run-${index}`}>
                {run.subgroup ? (
                  <>
                    {index > 0 ? <DropdownMenuSeparator /> : null}
                    <DropdownMenuLabel>{run.subgroup}</DropdownMenuLabel>
                  </>
                ) : null}
                {run.items.map((item) => {
                  const active = item.href === current;
                  const ItemGlyph = item.icon;
                  return (
                    <DropdownMenuLinkItem
                      key={item.id}
                      closeOnClick
                      aria-current={active ? "page" : undefined}
                      className={cn(active && "font-semibold text-primary [&_svg]:text-primary")}
                      render={<Link href={item.href} />}
                    >
                      <ItemGlyph aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    </DropdownMenuLinkItem>
                  );
                })}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function NavList({
  groups,
  collapsed,
  idPrefix,
  onNavigate,
}: {
  groups: readonly NavGroup[];
  collapsed: boolean;
  /** Keeps aria-controls ids unique between the docked and the drawer menu. */
  idPrefix: string;
  onNavigate?: () => void;
}) {
  const t = useTranslations("shell");
  const pathname = usePathname();
  // A click opens or folds a section only while the user stays on this page.
  const [clicked, setClicked] = useState<(NavToggle & { pathname: string }) | null>(null);
  // Forget it on the next page, so coming back starts from the page's own section again.
  if (clicked && clicked.pathname !== pathname) setClicked(null);
  const toggle = clicked?.pathname === pathname ? clicked : undefined;
  const current = activeItemHref(
    groups.flatMap((g) => g.items),
    pathname,
  );
  const activeSection = activeSectionId(groups, current);
  const { pending, step } = usePendingNavigation();
  const opening =
    pending && !pending.samePage && reached(step, "bar")
      ? activeItemHref(
          groups.flatMap((g) => g.items),
          pending.path,
        )
      : undefined;

  // Docked to icons: sections that can't fold keep their item icons; every
  // other section is one icon with a flyout, so the grouping stays visible.
  if (collapsed) {
    return (
      <ul className="flex flex-col gap-1">
        {groups.map((group) =>
          group.foldable === false || (group.lead && group.items.length < 2) ? (
            <li key={group.id} data-section={group.id}>
              <ul role="group" aria-label={group.label} className="flex flex-col gap-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.id}
                    item={item}
                    active={item.href === current}
                    opening={item.href === opening}
                    collapsed
                    onNavigate={onNavigate}
                  />
                ))}
              </ul>
              <div aria-hidden="true" className="mx-3 mt-2 mb-1 h-px bg-border" />
            </li>
          ) : (
            <Fragment key={group.id}>
              <SectionFlyout
                group={group}
                current={current}
                opening={opening !== undefined && group.items.some((i) => i.href === opening)}
                holdsActive={group.id === activeSection}
              />
              {group.lead ? (
                <li aria-hidden="true" className="mx-3 mt-1 mb-1 h-px bg-border" />
              ) : null}
            </Fragment>
          ),
        )}
      </ul>
    );
  }

  const openSection = openSectionId(groups, { activeHref: current, pathname, toggle });
  const setOpen = (sectionId: string, open: boolean) => setClicked({ sectionId, open, pathname });

  return (
    <div className="flex flex-col gap-0.5">
      {groups.map((group) => {
        const lead = group.lead ? group.items[0] : undefined;
        const items = lead ? group.items.slice(1) : group.items;
        // A lead section with nothing under its own page is just that link.
        const foldable = group.foldable !== false && items.length > 0;
        const open = !foldable || group.id === openSection;
        const listId = `${idPrefix}-nav-${group.id}`;
        const holdsActive = group.id === activeSection;
        const chevron = (
          <ChevronDown
            aria-hidden
            className={cn(
              "size-4 shrink-0 transition-transform duration-(--duration-fast)",
              !open && "-rotate-90",
            )}
          />
        );
        return (
          <div
            key={group.id}
            data-section={group.id}
            // Overview sits above the other sections, set apart by a line.
            className={cn(
              "flex flex-col gap-0.5",
              (!foldable || lead) && "mb-2 border-b border-border pb-2",
            )}
          >
            {lead ? (
              <div className="flex items-center gap-1">
                <ul className="min-w-0 flex-1">
                  <NavLink
                    item={lead}
                    active={lead.href === current}
                    opening={lead.href === opening}
                    collapsed={false}
                    onNavigate={onNavigate}
                  />
                </ul>
                {foldable ? (
                  <button
                    type="button"
                    aria-label={t("toggleSection", { section: group.label })}
                    aria-expanded={open}
                    aria-controls={listId}
                    onClick={() => setOpen(group.id, !open)}
                    className={cn(
                      navRowCls,
                      "w-control-md shrink-0 justify-center px-0 max-xl:w-touch",
                    )}
                  >
                    {chevron}
                  </button>
                ) : null}
              </div>
            ) : foldable ? (
              <button
                type="button"
                id={`${listId}-label`}
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => setOpen(group.id, !open)}
                className={cn(
                  navRowCls,
                  "w-full text-start",
                  holdsActive && "font-medium text-text",
                )}
              >
                {group.icon ? <group.icon aria-hidden className="size-4.5 shrink-0" /> : null}
                <span className="min-w-0 flex-1 truncate">{group.label}</span>
                {chevron}
              </button>
            ) : null}
            {items.length > 0 ? (
              <div
                id={listId}
                role="group"
                aria-labelledby={foldable && !lead ? `${listId}-label` : undefined}
                aria-label={foldable && !lead ? undefined : group.label}
                // Folded pages stay mounted so the fold can animate, but out of
                // reach for the keyboard and screen readers.
                aria-hidden={open ? undefined : true}
                inert={!open}
                data-slot={foldable ? "nav-tree" : undefined}
                data-state={open ? "open" : "closed"}
                className="fold-panel"
              >
                <div
                  className={cn(
                    "flex min-h-0 flex-col gap-0.5 overflow-hidden",
                    // The section's pages hang on a line under its icon.
                    foldable && "ms-5 border-s border-border ps-2",
                    foldable && open && "mt-0.5 mb-1.5",
                    foldable && "transition-[margin] duration-(--duration-slow) ease-out",
                  )}
                >
                  {subgroupRuns(items).map((run, index) => (
                    <div key={run.subgroup ?? `run-${index}`} className="flex flex-col gap-0.5">
                      {run.subgroup ? (
                        <p className="px-2.5 pt-2 pb-0.5 text-secondary text-text-subtle">
                          {run.subgroup}
                        </p>
                      ) : null}
                      <ul className="flex flex-col gap-0.5">
                        {run.items.map((item) => (
                          <NavLink
                            key={item.id}
                            item={item}
                            active={item.href === current}
                            opening={item.href === opening}
                            collapsed={false}
                            nested={foldable}
                            onNavigate={onNavigate}
                          />
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function SidebarNav({
  groups,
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
        {/* The toggle keeps its row: docked to icons, it takes the logo's place. */}
        <div
          className={cn(
            "flex h-topbar shrink-0 items-center gap-2 px-4",
            collapsed ? "justify-center" : "justify-between",
          )}
        >
          {collapsed ? null : (
            <Link href="/" aria-label={`${brand.appName}, ${t("home")}`} className="rounded-md">
              <BrandLogo />
            </Link>
          )}
          <IconButton
            label={collapsed ? t("expandSidebar") : t("collapseSidebar")}
            aria-expanded={!collapsed}
            onClick={() => onCollapsedChange(!collapsed)}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </IconButton>
        </div>
        <nav aria-label={t("mainNav")} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <NavList groups={groups} collapsed={collapsed} idPrefix="docked" />
        </nav>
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
