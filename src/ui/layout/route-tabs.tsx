"use client";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "../lib/cn";
import { activeNavHref } from "./nav/nav";

export interface RouteTab {
  href: string;
  /** Already translated. */
  label: string;
}

/**
 * A tab strip whose tabs are sibling pages: each tab is a link and the current
 * page's tab is marked. Looks like `Tabs`. Used where one menu item stands for
 * several pages (Users and Roles, Telegram Groups and Users; ADR-067 amended
 * 2026-12-19). Pass only the tabs the user may open; with fewer than two it
 * renders nothing.
 */
export function RouteTabs({
  tabs,
  label,
  className,
}: {
  tabs: readonly RouteTab[];
  label: string;
  className?: string;
}) {
  const pathname = usePathname();
  if (tabs.length < 2) return null;
  const current = activeNavHref(
    tabs.map((tab) => tab.href),
    pathname,
  );
  return (
    <nav aria-label={label} className={className}>
      <ul className="flex [scrollbar-width:none] gap-1 overflow-x-auto border-b border-border">
        {tabs.map((tab) => {
          const active = tab.href === current;
          return (
            <li key={tab.href} className="shrink-0">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-control-md items-center border-b-2 border-transparent px-3 text-nav whitespace-nowrap text-text-muted hover:text-text max-md:h-touch",
                  active && "border-primary font-semibold text-text",
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
