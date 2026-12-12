"use client";
/*
 * Adapted from TailAdmin free v2.5.2 (MIT) layout/app-layout/sidebar.
 * Docked at xl and up (expanded or collapsed to icons), overlay drawer below xl.
 */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useTranslations } from "next-intl";
import { BrandLogo, brand } from "../brand";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "../lib/cn";
import { IconButton } from "../primitives/button";
import { Tooltip } from "../primitives/tooltip";
import { activeNavHref, type NavGroup } from "./nav/nav";

interface SidebarNavProps {
  groups: readonly NavGroup[];
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

function NavList({
  groups,
  collapsed,
  onNavigate,
}: {
  groups: readonly NavGroup[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const current = activeNavHref(
    groups.flatMap((g) => g.items.map((i) => i.href)),
    pathname,
  );
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.id} className="flex flex-col gap-0.5">
          {collapsed ? (
            <div aria-hidden="true" className="mx-3 mb-1 h-px bg-border first:hidden" />
          ) : (
            <p className="px-3 pb-1 text-secondary font-medium tracking-wide text-text-subtle uppercase">
              {group.label}
            </p>
          )}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = item.href === current;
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
                <li key={item.id}>
                  {collapsed ? (
                    <Tooltip content={item.label} side="right">
                      {link}
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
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
          <NavList groups={groups} collapsed={collapsed} />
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
                onNavigate={() => onMobileOpenChange(false)}
              />
            </nav>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
