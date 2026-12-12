"use client";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "../lib/cn";
import { activeNavHref, type NavItem } from "./nav/nav";

/** Bottom navigation for field layouts (phones). At most 5 destinations. */
export function MobileNav({ items, label }: { items: readonly NavItem[]; label: string }) {
  const pathname = usePathname();
  const current = activeNavHref(
    items.slice(0, 5).map((i) => i.href),
    pathname,
  );
  return (
    <nav
      aria-label={label}
      className="dark fixed inset-x-0 bottom-0 z-30 border-t border-border bg-chrome-sidebar pb-safe md:hidden"
    >
      <ul className="flex">
        {items.slice(0, 5).map((item) => {
          const active = item.href === current;
          const Glyph = item.icon;
          return (
            <li key={item.id} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-touch flex-col items-center justify-center gap-0.5 py-1.5 text-secondary text-text-muted",
                  active && "text-primary",
                )}
              >
                <Glyph aria-hidden className="size-5" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
