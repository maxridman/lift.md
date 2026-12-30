"use client";
/*
 * Adapted from TailAdmin free v2.5.2 (MIT) layout/app-layout. Sidebar, top bar
 * (menu, search, slot, notifications, user menu) and the main content area.
 */
import { Menu } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { ShellPrefs } from "@/platform/prefs";
import type { PermissionCode } from "@/platform/actor";
import { IconButton } from "../primitives/button";
import { ToastProvider } from "../primitives/toast";
import { TooltipProvider } from "../primitives/tooltip";
import { GlobalSearch, type SearchResult } from "./global-search";
import { filterNav, flattenNav, type NavGroup } from "./nav/nav";
import { NavigationBar, NavigationWindow, PendingNavigationProvider } from "./navigation-progress";
import { NotificationBell, type NotificationItem } from "./notification-bell";
import { PreferencesProvider, type PreferencesSync } from "./preferences-context";
import { ShellProvider, useShell } from "./shell-context";
import { SidebarNav } from "./sidebar-nav";
import { UserMenu, type ShellUser } from "./user-menu";

export interface AppShellProps {
  nav: readonly NavGroup[];
  user: ShellUser;
  /** Server-provided permission codes; filtering here is cosmetic. */
  permissions: readonly string[];
  initialPrefs: ShellPrefs;
  /** Signed-in pages: save preferences per user (theme, language, shell, tables, views). */
  preferences?: PreferencesSync;
  notifications?: {
    items: readonly NotificationItem[];
    unreadCount: number;
    onMarkAllRead?: () => void;
    onOpen?: (id: string) => void;
    allHref?: string;
  };
  onSearch?: (query: string) => Promise<SearchResult[]>;
  /** Signs the user out; the user menu shows the item only when this is set. */
  onSignOut?: () => void;
  /** Extra top-bar content (e.g. the dev role switcher in /ui-preview). */
  topBarSlot?: ReactNode;
  children: ReactNode;
}

export function AppShell(props: AppShellProps) {
  const shell = (
    <ShellProvider initialPrefs={props.initialPrefs} permissions={props.permissions}>
      <TooltipProvider delay={300}>
        <ToastProvider>
          <PendingNavigationProvider>
            <ShellFrame {...props} />
          </PendingNavigationProvider>
        </ToastProvider>
      </TooltipProvider>
    </ShellProvider>
  );
  return props.preferences ? (
    <PreferencesProvider sync={props.preferences}>{shell}</PreferencesProvider>
  ) : (
    shell
  );
}

function ShellFrame({
  nav,
  user,
  notifications,
  onSearch,
  onSignOut,
  topBarSlot,
  children,
}: AppShellProps) {
  const t = useTranslations("shell");
  const { prefs, setSidebarCollapsed, permissions } = useShell();
  const [mobileOpen, setMobileOpen] = useState(false);
  const groups = useMemo(
    () => filterNav(nav, (p: PermissionCode) => permissions.has(p)),
    [nav, permissions],
  );
  const flat = useMemo(() => flattenNav(groups), [groups]);
  const labelOf = useCallback(
    (path: string) => flat.find((item) => item.href === path)?.label,
    [flat],
  );

  return (
    <div className="flex min-h-dvh bg-bg">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-surface px-3 py-2 text-body text-text focus:not-sr-only focus:fixed focus:start-2 focus:top-2"
      >
        {t("skipToContent")}
      </a>
      <SidebarNav
        groups={groups}
        collapsed={prefs.sidebarCollapsed}
        onCollapsedChange={setSidebarCollapsed}
        mobileOpen={mobileOpen}
        onMobileOpenChange={setMobileOpen}
      />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <header className="dark sticky top-0 z-30 flex h-topbar shrink-0 items-center gap-3 border-b border-border bg-chrome-topbar px-page-x xl:px-page-x-desktop">
          <IconButton
            label={t("openMenu")}
            className="xl:hidden"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <Menu />
          </IconButton>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <GlobalSearch navItems={flat} onSearch={onSearch} />
          </div>
          {topBarSlot}
          {notifications ? (
            <NotificationBell
              items={notifications.items}
              unreadCount={notifications.unreadCount}
              onMarkAllRead={notifications.onMarkAllRead}
              onOpen={notifications.onOpen}
              allHref={notifications.allHref}
            />
          ) : null}
          <UserMenu user={user} onSignOut={onSignOut} />
          <NavigationBar className="absolute inset-x-0 top-full" />
        </header>
        <main
          id="main"
          tabIndex={-1}
          data-density={prefs.density}
          className="mx-auto flex w-full max-w-content-max min-w-0 flex-1 flex-col gap-section px-page-x py-6 outline-none xl:px-page-x-desktop"
        >
          {children}
        </main>
        <NavigationWindow labelOf={labelOf} />
      </div>
    </div>
  );
}
